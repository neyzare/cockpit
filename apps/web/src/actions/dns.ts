"use server";
import { z } from "zod";
import { diffZone, dnsOpSchema, domainNameSchema, emailTemplate, emailTemplateOps, idSchema, pointToServerOps, zoneHash, type DnsOp } from "@cockpit/core";
import { env } from "@/env";
import { defineAction, UserError } from "@/lib/action";
import { db } from "@/lib/db";
import { ovh } from "@/lib/providers";

async function liveZone(domain: string) {
  const d = await db.domain.findUnique({ where: { name: domain } });
  if (!d || d.registrar !== "OVH") throw new UserError("Zone DNS non gérée par OVH dans le cockpit.");
  const client = await ovh("WRITE");
  return { d, client, records: await client.listRecords(domain) };
}

async function mirror(domainId: string, records: Awaited<ReturnType<typeof liveZone>>["records"]) {
  await db.$transaction([
    db.dnsRecord.deleteMany({ where: { domainId } }),
    db.dnsRecord.createMany({
      data: records
        .filter((r) => ["A", "AAAA", "CNAME", "MX", "TXT", "CAA", "NS", "SRV"].includes(r.type))
        .map((r) => ({ domainId, externalId: r.externalId, subdomain: r.subdomain, type: r.type as "A", target: r.target, ttl: r.ttl })),
    }),
  ]);
}

const preview = (records: Awaited<ReturnType<typeof liveZone>>["records"], ops: DnsOp[]) => ({ ops, diff: diffZone(records, ops), hash: zoneHash(records) });

export const previewDnsChange = defineAction({ name: "dns.preview", schema: z.object({ domain: domainNameSchema, ops: z.array(dnsOpSchema).min(1).max(50) }), audit: false }, async ({ domain, ops }) => {
  const { d, records } = await liveZone(domain);
  await mirror(d.id, records);
  return preview(records, ops);
});

export const previewPointToServer = defineAction({ name: "dns.preview.point", schema: z.object({ domain: domainNameSchema, serverId: idSchema }), audit: false }, async ({ domain, serverId }) => {
  const server = await db.server.findUniqueOrThrow({ where: { id: serverId } });
  if (!server.ipv4) throw new UserError("Ce serveur n'a pas d'IPv4.");
  const { d, records } = await liveZone(domain);
  await mirror(d.id, records);
  const ops = pointToServerOps(records, server.ipv4, server.ipv6?.replace(/::\/\d+$/, "::1") ?? null);
  if (ops.length === 0) throw new UserError("La zone pointe déjà vers ce serveur.");
  return { ...preview(records, ops), warning: server.role !== "CLIENTS" ? `Le serveur « ${server.name} » n'est pas étiqueté « clients ».` : null };
});

export const previewEmailTemplate = defineAction(
  {
    name: "dns.preview.email",
    schema: z.object({ domain: domainNameSchema, provider: z.enum(["OVH", "ZOHO", "GOOGLE"]), dkimSelector: z.string().trim().max(63).optional(), dkimValue: z.string().trim().max(2000).optional(), dmarcRua: z.email().optional().or(z.literal("").transform(() => undefined)) }),
    audit: false,
  },
  async ({ domain, provider, dkimSelector, dkimValue, dmarcRua }) => {
    const { d, records } = await liveZone(domain);
    await mirror(d.id, records);
    const tpl = emailTemplate(provider, { dkimSelector: dkimSelector || undefined, dkimValue: dkimValue || undefined, dmarcRua });
    return { ...preview(records, emailTemplateOps(records, tpl)), notes: tpl.notes };
  },
);

/** Applique les opérations si la zone n'a pas bougé depuis l'aperçu. Step-up + nom de domaine retapé. */
export const applyDnsChange = defineAction(
  { name: "dns.apply", schema: z.object({ domain: domainNameSchema, ops: z.array(dnsOpSchema).min(1).max(50), hash: z.string().length(64), confirm: z.string() }), stepUp: true },
  async ({ domain, ops, hash, confirm }, ctx) => {
    if (confirm !== domain) throw new UserError("Le nom saisi ne correspond pas.");
    const { d, client, records } = await liveZone(domain);
    // eslint-disable-next-line security/detect-possible-timing-attacks -- empreinte de zone publique, pas un secret
    if (zoneHash(records) !== hash) throw new UserError("La zone a changé depuis l'aperçu : relance l'aperçu.");
    ctx.audit = { targetType: "domain", targetId: d.id, before: records.map((r) => ({ ...r, externalId: String(r.externalId) })), after: ops };
    diffZone(records, ops); // revalide les identifiants
    for (const o of ops) {
      if (o.op === "create") await client.createRecord(domain, { ...o.record, ttl: o.record.ttl ?? null });
      if (o.op === "update") await client.updateRecord(domain, o.externalId, { subdomain: o.record.subdomain, target: o.record.target, ttl: o.record.ttl ?? null });
      if (o.op === "delete") await client.deleteRecord(domain, o.externalId);
    }
    await client.refreshZone(domain);
    if (!env.DRY_RUN) await mirror(d.id, await client.listRecords(domain));
    return { applied: ops.length, dryRun: env.DRY_RUN };
  },
);
