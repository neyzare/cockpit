"use server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { checkSpendLimit, domainNameSchema, idSchema, startOfMonthInZone, threeYearCostCents } from "@cockpit/core";
import { env } from "@/env";
import { defineAction, UserError } from "@/lib/action";
import { db } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { ovh } from "@/lib/providers";
import { getSetting } from "@/lib/settings";

const tldOf = (d: string) => d.slice(d.indexOf(".") + 1);

export const requestSync = defineAction({ name: "sync.request", schema: z.object({ job: z.enum(["sync/ovh-domains", "sync/coolify-apps", "sync/hetzner-servers"]) }) }, async ({ job }) => {
  await enqueue(job, {}, { singletonKey: job });
  return { queued: true };
});

/** Domaine chez un autre registrar (IONOS...) : saisi à la main, expiration suivie par RDAP, DNS gérés hors cockpit. */
export const addExternalDomain = defineAction({ name: "domain.add_external", schema: z.object({ domain: domainNameSchema }) }, async ({ domain }, ctx) => {
  if (await db.domain.findUnique({ where: { name: domain } })) throw new UserError("Ce domaine est déjà géré.");
  const row = await db.domain.create({ data: { name: domain, registrar: "OTHER" } });
  ctx.audit = { targetType: "domain", targetId: row.id, after: { domain } };
  return { id: row.id };
});

async function existingDomain(name: string) {
  const d = await db.domain.findUnique({ where: { name } });
  if (!d) throw new UserError("Domaine inconnu du cockpit.");
  return d;
}

/** Disponibilité + prix de création ET de renouvellement + coût sur 3 ans. */
export const searchDomain = defineAction({ name: "domain.search", schema: z.object({ domain: domainNameSchema }), audit: false }, async ({ domain }) => {
  const client = await ovh("WRITE");
  const cart = await client.createCart();
  const [availability, renew] = await Promise.all([client.checkAvailability(cart, domain), client.renewPrices()]);
  const renewPriceCents = renew.get(tldOf(domain)) ?? null;
  return {
    domain,
    ...availability,
    renewPriceCents,
    threeYearCents: availability.createPriceCents !== null && renewPriceCents !== null ? threeYearCostCents(availability.createPriceCents, renewPriceCents) : null,
  };
});

async function spentThisMonth() {
  const from = startOfMonthInZone(new Date());
  const r = await db.domainOrder.aggregate({ where: { dryRun: false, status: { in: ["SUBMITTED", "PAID"] }, submittedAt: { gte: from } }, _sum: { priceCents: true } });
  return r._sum.priceCents ?? 0;
}

/** Étape 1 : panier OVH, titulaire = client, prix TTC réel. Rien n'est payé. */
export const prepareDomainOrder = defineAction(
  { name: "domain.order.prepare", schema: z.object({ domain: domainNameSchema, clientId: idSchema, durationYears: z.coerce.number().int().min(1).max(10).default(1) }) },
  async ({ domain, clientId, durationYears }, ctx) => {
    const c = await db.client.findUniqueOrThrow({ where: { id: clientId } });
    const { siren, legalForm, contactPhone } = c;
    if (!siren || !legalForm || !contactPhone) {
      const missing = [!siren && "SIREN", !legalForm && "forme juridique", !contactPhone && "téléphone"].filter(Boolean);
      throw new UserError(`Fiche client incomplète (${missing.join(", ")}) : le client doit être titulaire du domaine.`);
    }
    if (await db.domain.findUnique({ where: { name: domain } })) throw new UserError("Ce domaine est déjà géré.");

    const client = await ovh("WRITE");
    const cartId = await client.createCart();
    const availability = await client.checkAvailability(cartId, domain);
    if (!availability.available || availability.createPriceCents === null) throw new UserError("Domaine indisponible à l'achat.");
    if (availability.premium) throw new UserError("Domaine premium : achat manuel uniquement.");
    const renew = (await client.renewPrices()).get(tldOf(domain)) ?? availability.createPriceCents;

    let ownerContactId = c.ovhContactId;
    if (!ownerContactId) {
      ownerContactId = await client.createOwnerContact({
        organisationName: c.legalName, siren, legalForm, firstName: c.contactFirstName, lastName: c.contactLastName,
        email: c.contactEmail, phone: contactPhone, address: { line1: c.addressLine, zip: c.postalCode, city: c.city, country: c.country },
      });
      if (!env.DRY_RUN) await db.client.update({ where: { id: clientId }, data: { ovhContactId: ownerContactId } });
    }

    let priceCents = availability.createPriceCents * durationYears;
    if (!env.DRY_RUN) {
      await client.addDomainToCart(cartId, domain, durationYears, ownerContactId);
      priceCents = (await client.previewCheckout(cartId)).totalCents;
    }
    const limit = await getSetting("spendLimitCents");
    const budget = checkSpendLimit(await spentThisMonth(), priceCents, limit);
    if (!budget.allowed) throw new UserError(`Plafond mensuel atteint : il reste ${(budget.remainingCents / 100).toFixed(2)} € sur ${(limit / 100).toFixed(2)} €.`);

    const order = await db.domainOrder.create({
      data: { idempotencyKey: randomUUID(), domainName: domain, clientId, durationYears, priceCents, renewPriceCents: renew, dryRun: env.DRY_RUN, ovhCartId: cartId, createdById: ctx.actor.userId },
      select: { id: true, idempotencyKey: true, domainName: true, priceCents: true, renewPriceCents: true, durationYears: true, dryRun: true },
    });
    ctx.audit = { targetType: "domainOrder", targetId: order.id, after: { domain, clientId, priceCents, dryRun: env.DRY_RUN } };
    return { ...order, owner: c.legalName, threeYearCents: threeYearCostCents(priceCents, renew), remainingBudgetCents: budget.remainingCents };
  },
);

/**
 * Étape 2 : paiement. Step-up passkey, nom retapé, idempotence (la ligne est réservée AVANT l'appel OVH :
 * un double clic retrouve la commande déjà soumise), plafond revérifié sous verrou.
 */
export const confirmDomainOrder = defineAction(
  { name: "domain.order.submit", schema: z.object({ orderId: idSchema, idempotencyKey: z.uuid(), confirm: z.string() }), stepUp: true },
  async ({ orderId, idempotencyKey, confirm }, ctx) => {
    ctx.audit = { targetType: "domainOrder", targetId: orderId };
    const claimed = await db.$transaction(async (tx) => {
      // verrou ligne + verrou global des commandes (le plafond se calcule sur toutes)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424242)`;
      const order = await tx.domainOrder.findUnique({ where: { id: orderId } });
      if (!order || order.idempotencyKey !== idempotencyKey) throw new UserError("Commande introuvable.");
      if (confirm !== order.domainName) throw new UserError("Le nom saisi ne correspond pas.");
      if (order.status !== "DRAFT") return { order, already: true };
      if (Date.now() - order.createdAt.getTime() > 30 * 60_000) throw new UserError("Commande expirée : relance la recherche (le panier OVH n'est plus valide).");
      const from = startOfMonthInZone(new Date());
      const spent = await tx.domainOrder.aggregate({ where: { dryRun: false, status: { in: ["SUBMITTED", "PAID"] }, submittedAt: { gte: from } }, _sum: { priceCents: true } });
      const limit = await getSetting("spendLimitCents");
      if (!order.dryRun && !checkSpendLimit(spent._sum.priceCents ?? 0, order.priceCents, limit).allowed) throw new UserError("Plafond mensuel atteint.");
      const updated = await tx.domainOrder.update({ where: { id: orderId }, data: { status: "SUBMITTED", submittedAt: new Date() } });
      return { order: updated, already: false };
    });
    if (claimed.already) return { status: claimed.order.status, ovhOrderId: claimed.order.ovhOrderId, duplicate: true };

    const { order } = claimed;
    try {
      if (!order.ovhCartId) throw new UserError("Panier OVH manquant : relance la recherche.");
      const r = await (await ovh("WRITE")).checkout(order.ovhCartId);
      await db.domainOrder.update({ where: { id: orderId }, data: { ovhOrderId: r.orderId } });
      // en dry-run rien n'est acheté : le domaine n'entre pas dans le cockpit
      if (!order.dryRun) await db.domain.create({ data: { name: order.domainName, clientId: order.clientId, registrar: "OVH", autoRenew: true, renewPriceCents: order.renewPriceCents } });
      ctx.audit.after = { domain: order.domainName, ovhOrderId: r.orderId, priceCents: order.priceCents, dryRun: order.dryRun };
      await enqueue("sync/ovh-domains", {}, { singletonKey: "sync/ovh-domains" }).catch(() => undefined);
      return { status: "SUBMITTED", ovhOrderId: r.orderId, duplicate: false };
    } catch (e) {
      await db.domainOrder.update({ where: { id: orderId }, data: { status: "FAILED", error: e instanceof Error ? e.message.slice(0, 500) : "erreur" } });
      throw e;
    }
  },
);

const toggleSchema = z.object({ domain: domainNameSchema, enabled: z.boolean() });

export const setAutoRenew = defineAction({ name: "domain.autorenew", schema: toggleSchema, stepUp: true }, async ({ domain, enabled }, ctx) => {
  const d = await existingDomain(domain);
  await (await ovh("WRITE")).setAutoRenew(domain, enabled);
  if (!env.DRY_RUN) await db.domain.update({ where: { id: d.id }, data: { autoRenew: enabled } });
  ctx.audit = { targetType: "domain", targetId: d.id, before: { autoRenew: d.autoRenew }, after: { autoRenew: enabled } };
  return { ok: true };
});

export const setTransferLock = defineAction({ name: "domain.transferlock", schema: toggleSchema, stepUp: true }, async ({ domain, enabled }, ctx) => {
  const d = await existingDomain(domain);
  await (await ovh("WRITE")).setTransferLock(domain, enabled);
  if (!env.DRY_RUN) await db.domain.update({ where: { id: d.id }, data: { transferLock: enabled } });
  ctx.audit = { targetType: "domain", targetId: d.id, before: { transferLock: d.transferLock }, after: { transferLock: enabled } };
  return { ok: true };
});

export const setDnssec = defineAction({ name: "domain.dnssec", schema: toggleSchema, stepUp: true }, async ({ domain, enabled }, ctx) => {
  const d = await existingDomain(domain);
  await (await ovh("WRITE")).setDnssec(domain, enabled);
  if (!env.DRY_RUN) await db.domain.update({ where: { id: d.id }, data: { dnssec: enabled } });
  ctx.audit = { targetType: "domain", targetId: d.id, before: { dnssec: d.dnssec }, after: { dnssec: enabled } };
  return { ok: true };
});

/** Code de transfert : affiché uniquement après step-up, jamais stocké. */
export const revealAuthCode = defineAction({ name: "domain.authcode.reveal", schema: z.object({ domain: domainNameSchema }), stepUp: true }, async ({ domain }, ctx) => {
  const d = await existingDomain(domain);
  ctx.audit = { targetType: "domain", targetId: d.id };
  return { code: await (await ovh("WRITE")).getAuthCode(domain) };
});

export const linkDomainToClient = defineAction({ name: "domain.link", schema: z.object({ domain: domainNameSchema, clientId: idSchema.nullable() }) }, async ({ domain, clientId }, ctx) => {
  const d = await existingDomain(domain);
  await db.domain.update({ where: { id: d.id }, data: { clientId } });
  ctx.audit = { targetType: "domain", targetId: d.id, before: { clientId: d.clientId }, after: { clientId } };
  return { ok: true };
});
