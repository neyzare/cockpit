"use server";
import { z } from "zod";
import { idSchema, localDateTimeToUtc, thresholdsSchema, providerSecretSchemas, PROVIDERS, WRITE_CAPABLE, type Provider } from "@cockpit/core";
import { loadThresholds, saveCredential, sendToChannel } from "@cockpit/db";
import {
  createCoolifyClient, createGithubClient, createHetznerClient, createNtfy, createOvhClient, createPageSpeedClient,
} from "@cockpit/integrations";
import { defineAction, UserError } from "@/lib/action";
import { db } from "@/lib/db";
import { secret } from "@/lib/providers";
import { brandSchema, setSetting } from "@/lib/settings";

const usageSchema = z.enum(["READ", "WRITE"]);

/** Enregistrement d'un identifiant fournisseur : chiffré, jamais renvoyé. Step-up obligatoire. */
export const saveProviderCredential = defineAction(
  { name: "credential.save", schema: z.object({ provider: z.enum(PROVIDERS as [Provider, ...Provider[]]), usage: usageSchema, label: z.string().trim().min(1).max(100), secret: z.record(z.string(), z.string()) }), stepUp: true },
  async ({ provider, usage, label, secret: raw }, ctx) => {
    if (usage === "WRITE" && !WRITE_CAPABLE.includes(provider)) throw new UserError("Ce fournisseur n'a qu'un usage (lecture / envoi).");
    const cleaned = Object.fromEntries(Object.entries(raw).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, v.trim()]));
    const parsed = providerSecretSchemas[provider].safeParse(cleaned);
    if (!parsed.success) throw new UserError(`Champs invalides : ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
    const r = await saveCredential(db, provider, usage, label, parsed.data as never);
    ctx.audit = { targetType: "credential", targetId: r.id, after: { provider, usage, label, fields: Object.keys(cleaned) } };
    return { id: r.id };
  },
);

/** « Tester la connexion » : appel en lecture seule, met à jour la date et le résultat. */
export const testProviderConnection = defineAction({ name: "credential.test", schema: z.object({ provider: z.enum(PROVIDERS as [Provider, ...Provider[]]), usage: usageSchema }) }, async ({ provider, usage }, ctx) => {
  const base = { dryRun: true };
  let details: unknown;
  let ok = true;
  try {
    switch (provider) {
      case "ovh": details = await createOvhClient({ ...base, credentials: await secret("ovh", usage) }).test(); break;
      case "coolify": { const s = await secret("coolify", usage); details = await createCoolifyClient({ ...base, baseUrl: s.baseUrl, token: s.token }).test(); break; }
      case "hetzner": details = await createHetznerClient({ ...base, token: (await secret("hetzner", usage)).token }).test(); break;
      case "github": details = await createGithubClient({ token: (await secret("github", usage)).token }).test(); break;
      case "pagespeed": details = { ok: true, score: (await createPageSpeedClient({ apiKey: (await secret("pagespeed", usage)).apiKey }).run("https://example.com")).score }; break;
      case "ntfy": await createNtfy(await secret("ntfy", usage)).send({ title: "Test Cockpit", body: "Connexion ntfy OK", severity: "INFO" }); details = { ok: true }; break;
      default: details = { ok: true, note: "Utilise « Tester » sur un canal d'alerte pour un envoi réel." };
    }
  } catch (e) {
    ok = false;
    details = { ok: false, error: e instanceof Error ? e.message : "échec" };
  }
  const row = await db.providerCredential.update({ where: { provider_usage: { provider, usage } }, data: { lastTestedAt: new Date(), lastTestOk: ok } });
  ctx.audit = { targetType: "credential", targetId: row.id, after: { ok } };
  return { ok, details: JSON.parse(JSON.stringify(details)) as unknown };
});

export const setSpendLimit = defineAction({ name: "settings.spendlimit", schema: z.object({ euros: z.coerce.number().min(0).max(5000) }), stepUp: true }, async ({ euros }, ctx) => {
  const cents = Math.round(euros * 100);
  await setSetting("spendLimitCents", cents);
  ctx.audit = { targetType: "setting", targetId: "spendLimitCents", after: { cents } };
  return { cents };
});

export const saveBrand = defineAction({ name: "settings.brand", schema: brandSchema }, async (brand, ctx) => {
  await setSetting("brand", brand);
  ctx.audit = { targetType: "setting", targetId: "brand", after: brand };
  return { ok: true };
});

/** Seuils d'alerte : pris en compte par le worker au prochain check (relus à chaque exécution). */
export const saveThresholds = defineAction({ name: "settings.thresholds", schema: thresholdsSchema, stepUp: true }, async (t, ctx) => {
  const before = await loadThresholds(db);
  await db.setting.upsert({ where: { key: "thresholds" }, create: { key: "thresholds", value: t }, update: { value: t } });
  ctx.audit = { targetType: "setting", targetId: "thresholds", before, after: t };
  return { ok: true };
});

const channelSchema = z.object({
  id: idSchema.optional().or(z.literal("").transform(() => undefined)),
  type: z.enum(["EMAIL", "NTFY", "TELEGRAM", "WEBHOOK"]),
  name: z.string().trim().min(1).max(100),
  to: z.email().optional().or(z.literal("").transform(() => undefined)),
  critical: z.enum(["IMMEDIATE", "DIGEST", "OFF"]).default("IMMEDIATE"),
  warning: z.enum(["IMMEDIATE", "DIGEST", "OFF"]).default("DIGEST"),
});

/** Canal + règles : critique -> immédiat, avertissement -> digest de 8 h (par défaut). */
export const saveAlertChannel = defineAction({ name: "alert.channel.save", schema: channelSchema, stepUp: true }, async (c, ctx) => {
  if (c.type === "EMAIL" && !c.to) throw new UserError("Destinataire requis pour un canal email.");
  const data = { type: c.type, name: c.name, config: c.type === "EMAIL" ? { to: c.to } : {} };
  const ch = c.id ? await db.alertChannel.update({ where: { id: c.id }, data }) : await db.alertChannel.create({ data });
  await db.alertRule.deleteMany({ where: { channelId: ch.id } });
  const rules = ([["CRITICAL", c.critical], ["WARNING", c.warning]] as const).filter(([, m]) => m !== "OFF").map(([severity, mode]) => ({ channelId: ch.id, severity, mode: mode as "IMMEDIATE" | "DIGEST" }));
  await db.alertRule.createMany({ data: rules });
  ctx.audit = { targetType: "alertChannel", targetId: ch.id, after: c };
  return { id: ch.id };
});

export const deleteAlertChannel = defineAction({ name: "alert.channel.delete", schema: z.object({ id: idSchema }), stepUp: true }, async ({ id }, ctx) => {
  await db.alertChannel.delete({ where: { id } });
  ctx.audit = { targetType: "alertChannel", targetId: id };
  return { ok: true };
});

export const testAlertChannel = defineAction({ name: "alert.channel.test", schema: z.object({ id: idSchema }) }, async ({ id }, ctx) => {
  const ch = await db.alertChannel.findUniqueOrThrow({ where: { id } });
  await sendToChannel(db, ch, { title: "Test d'alerte Cockpit", body: "Si tu lis ceci, le canal fonctionne.", severity: "INFO" });
  ctx.audit = { targetType: "alertChannel", targetId: id };
  return { ok: true };
});

export const saveMaintenanceWindow = defineAction(
  { name: "maintenance.save", schema: z.object({ siteId: idSchema.optional().or(z.literal("").transform(() => undefined)), startsAt: z.string().max(30), endsAt: z.string().max(30), reason: z.string().trim().max(200).optional() }), stepUp: true },
  async ({ siteId, startsAt, endsAt, reason }, ctx) => {
    const from = localDateTimeToUtc(startsAt);
    const to = localDateTimeToUtc(endsAt);
    if (to <= from) throw new UserError("La fin doit être après le début.");
    if (to.getTime() - from.getTime() > 7 * 86_400_000) throw new UserError("Fenêtre limitée à 7 jours.");
    const w = await db.maintenanceWindow.create({ data: { siteId: siteId ?? null, startsAt: from, endsAt: to, reason: reason || null } });
    ctx.audit = { targetType: "site", targetId: siteId ?? "all", after: { startsAt: from, endsAt: to, reason } };
    return { id: w.id };
  },
);

export const deleteMaintenanceWindow = defineAction({ name: "maintenance.delete", schema: z.object({ id: idSchema }) }, async ({ id }, ctx) => {
  const w = await db.maintenanceWindow.delete({ where: { id } });
  ctx.audit = { targetType: "site", targetId: w.siteId ?? "all", before: w };
  return { ok: true };
});
