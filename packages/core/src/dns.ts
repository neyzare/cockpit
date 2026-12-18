import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { z } from "zod";

import { RECORD_TYPES, type RecordType } from "./constants.ts";

export { RECORD_TYPES, type RecordType };

const LABEL = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/i;
export const isHostname = (h: string) => {
  const host = h.endsWith(".") ? h.slice(0, -1) : h;
  return host.length > 0 && host.length <= 253 && host.split(".").every((l) => LABEL.test(l));
};

/** Sous-domaine relatif à la zone : "" (apex), "www", "_dmarc", "*.app"... */
export const subdomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .refine((s) => s === "" || s.split(".").every((l, i) => (i === 0 && l === "*") || LABEL.test(l)), "Sous-domaine invalide");

const fqdn = z.string().trim().toLowerCase().refine(isHostname, "Nom d'hôte invalide");

const targetByType: Record<RecordType, z.ZodType<string>> = {
  A: z.string().trim().refine(isIPv4, "IPv4 invalide"),
  AAAA: z.string().trim().refine(isIPv6, "IPv6 invalide"),
  CNAME: fqdn,
  MX: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => {
      const [prio, host, ...rest] = v.split(/\s+/);
      return rest.length === 0 && /^\d{1,5}$/.test(prio ?? "") && Number(prio) <= 65535 && isHostname(host ?? "");
    }, "Format attendu : « 10 mx.exemple.fr. »"),
  // TXT : ASCII imprimable, 4000 caractères max (OVH découpe en segments de 255)
  TXT: z.string().max(4000).regex(/^[\x20-\x7e]+$/, "TXT : caractères ASCII imprimables uniquement"),
  CAA: z
    .string()
    .trim()
    .regex(/^(0|128) (issue|issuewild|iodef) "[^"\s]{0,255}"$/, 'Format attendu : 0 issue "letsencrypt.org"'),
};

export const recordSchema = z
  .object({
    subdomain: subdomainSchema,
    type: z.enum(RECORD_TYPES),
    target: z.string(),
    ttl: z.number().int().min(60).max(86400).nullable().default(null),
  })
  .superRefine((r, ctx) => {
    const parsed = targetByType[r.type].safeParse(r.target);
    if (!parsed.success) ctx.addIssue({ code: "custom", path: ["target"], message: parsed.error.issues[0]?.message ?? "Valeur invalide" });
    if (r.type === "CNAME" && r.subdomain === "") ctx.addIssue({ code: "custom", path: ["type"], message: "CNAME interdit à l'apex" });
  });

export type RecordInput = z.input<typeof recordSchema>;
export interface DnsRecord {
  externalId: bigint | number | string;
  subdomain: string;
  type: string;
  target: string;
  ttl: number | null;
}

export type DnsOp =
  | { op: "create"; record: RecordInput }
  | { op: "update"; externalId: string; record: RecordInput }
  | { op: "delete"; externalId: string };

export const dnsOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create"), record: recordSchema }),
  z.object({ op: z.literal("update"), externalId: z.string().regex(/^\d+$/), record: recordSchema }),
  z.object({ op: z.literal("delete"), externalId: z.string().regex(/^\d+$/) }),
]);

const canon = (r: Pick<DnsRecord, "subdomain" | "type" | "target" | "ttl">) => `${r.subdomain}\t${r.type}\t${r.target}\t${r.ttl ?? ""}`;

/** Empreinte de la zone : si elle change entre l'aperçu et l'application, on refuse. */
export function zoneHash(records: DnsRecord[]): string {
  const lines = records.map((r) => `${String(r.externalId)}\t${canon(r)}`).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export interface DiffLine {
  kind: "add" | "remove" | "change";
  before?: string;
  after?: string;
}

export function diffZone(current: DnsRecord[], ops: DnsOp[]): DiffLine[] {
  const byId = new Map(current.map((r) => [String(r.externalId), r]));
  return ops.map((o): DiffLine => {
    if (o.op === "create") return { kind: "add", after: canon({ ...o.record, ttl: o.record.ttl ?? null }) };
    const existing = byId.get(o.externalId);
    if (!existing) throw new Error(`Enregistrement ${o.externalId} introuvable dans la zone`);
    if (o.op === "delete") return { kind: "remove", before: canon(existing) };
    return { kind: "change", before: canon(existing), after: canon({ ...o.record, ttl: o.record.ttl ?? null }) };
  });
}

/** « Pointer vers mon VPS » : A/AAAA sur @ et www, suppression des doublons et du CNAME www. */
export function pointToServerOps(current: DnsRecord[], ipv4: string, ipv6: string | null): DnsOp[] {
  const ops: DnsOp[] = [];
  for (const sub of ["", "www"]) {
    const here = current.filter((r) => r.subdomain === sub);
    if (sub === "www") {
      for (const c of here.filter((r) => r.type === "CNAME")) ops.push({ op: "delete", externalId: String(c.externalId) });
    }
    for (const [type, ip] of [["A", ipv4], ["AAAA", ipv6]] as const) {
      const existing = here.filter((r) => r.type === type);
      if (!ip) {
        for (const r of existing) ops.push({ op: "delete", externalId: String(r.externalId) });
        continue;
      }
      const [first, ...extra] = existing;
      if (!first) ops.push({ op: "create", record: { subdomain: sub, type, target: ip, ttl: 3600 } });
      else if (first.target !== ip) ops.push({ op: "update", externalId: String(first.externalId), record: { subdomain: sub, type, target: ip, ttl: first.ttl ?? 3600 } });
      for (const r of extra) ops.push({ op: "delete", externalId: String(r.externalId) });
    }
  }
  return ops;
}

export type MailProvider = "OVH" | "ZOHO" | "GOOGLE";

export interface EmailTemplate {
  records: RecordInput[];
  notes: string[];
}

/** Modèles MX / SPF / DKIM / DMARC. Je n'héberge aucun serveur mail : le client passe par l'un de ces fournisseurs. */
export function emailTemplate(provider: MailProvider, opts: { dkimSelector?: string; dkimValue?: string; dmarcRua?: string } = {}): EmailTemplate {
  const mx = (prio: number, host: string): RecordInput => ({ subdomain: "", type: "MX", target: `${prio} ${host}`, ttl: 3600 });
  const txt = (subdomain: string, target: string): RecordInput => ({ subdomain, type: "TXT", target, ttl: 3600 });
  const dmarc = txt("_dmarc", `v=DMARC1; p=quarantine; adkim=r; aspf=r${opts.dmarcRua ? `; rua=mailto:${opts.dmarcRua}` : ""}`);
  const dkim = opts.dkimSelector && opts.dkimValue ? [txt(`${opts.dkimSelector}._domainkey`, opts.dkimValue)] : [];
  switch (provider) {
    case "OVH":
      return {
        records: [mx(1, "mx1.mail.ovh.net."), mx(5, "mx2.mail.ovh.net."), mx(100, "mx3.mail.ovh.net."), txt("", "v=spf1 include:mx.ovh.com ~all"), dmarc, ...dkim],
        notes: ["DKIM : à activer dans l'espace client OVH (enregistrements fournis par OVH)."],
      };
    case "ZOHO":
      return {
        records: [mx(10, "mx.zoho.eu."), mx(20, "mx2.zoho.eu."), mx(50, "mx3.zoho.eu."), txt("", "v=spf1 include:zohomail.eu ~all"), dmarc, ...dkim],
        notes: ["DKIM : copier le sélecteur et la valeur depuis la console Zoho Mail (Domaines > Authentification)."],
      };
    case "GOOGLE":
      return {
        records: [mx(1, "smtp.google.com."), txt("", "v=spf1 include:_spf.google.com ~all"), dmarc, ...dkim],
        notes: ["DKIM : générer la clé dans la console Google Admin (Gmail > Authentifier les e-mails), sélecteur « google »."],
      };
  }
}

/** Applique un modèle email en remplaçant MX et SPF existants (jamais deux SPF). */
export function emailTemplateOps(current: DnsRecord[], tpl: EmailTemplate): DnsOp[] {
  const ops: DnsOp[] = [];
  const isSpf = (r: DnsRecord) => r.type === "TXT" && r.subdomain === "" && /^"?v=spf1/i.test(r.target);
  const replacedNames = new Set(tpl.records.filter((r) => r.type === "TXT").map((r) => r.subdomain));
  for (const r of current) {
    if ((r.type === "MX" && r.subdomain === "") || isSpf(r) || (r.type === "TXT" && r.subdomain !== "" && replacedNames.has(r.subdomain))) {
      ops.push({ op: "delete", externalId: String(r.externalId) });
    }
  }
  for (const record of tpl.records) ops.push({ op: "create", record });
  return ops;
}

/** Si des MX existent, SPF et DMARC doivent être présents. */
export function evaluateEmailDns(mx: string[], apexTxt: string[], dmarcTxt: string[]): { status: "OK" | "WARN"; problems: string[] } {
  if (mx.length === 0) return { status: "OK", problems: [] };
  const problems: string[] = [];
  const spf = apexTxt.filter((t) => /^"?v=spf1/i.test(t));
  if (spf.length === 0) problems.push("SPF absent");
  if (spf.length > 1) problems.push("Plusieurs enregistrements SPF (invalide)");
  if (!dmarcTxt.some((t) => /^"?v=DMARC1/i.test(t))) problems.push("DMARC absent");
  return { status: problems.length ? "WARN" : "OK", problems };
}
