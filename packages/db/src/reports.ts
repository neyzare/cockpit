import type { PrismaClient } from "./generated/client.ts";

export interface SiteReport {
  name: string;
  domain: string;
  uptimePct: number | null;
  avgLatencyMs: number | null;
  incidents: { title: string; startedAt: string; durationMin: number | null }[];
  downtimeMin: number;
  lighthouse: number | null;
  certDaysLeft: number | null;
}

export interface ReportSummary {
  client: string;
  month: string; // YYYY-MM
  sites: SiteReport[];
  deadlines: { label: string; date: string }[];
}

/** Bornes UTC du mois "YYYY-MM". */
export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) throw new Error("Mois invalide");
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
}

/** Chiffres du rapport mensuel d'un client (disponibilité, incidents, temps de réponse, Lighthouse, échéances). */
export async function computeMonthlyReport(db: PrismaClient, clientId: string, month: string): Promise<ReportSummary> {
  const { from, to } = monthRange(month);
  const client = await db.client.findUniqueOrThrow({
    where: { id: clientId },
    select: { legalName: true, domains: { select: { name: true, expiresAt: true } }, sites: { select: { id: true, name: true, domain: { select: { name: true } }, checks: { select: { id: true, type: true } } } } },
  });
  const sites: SiteReport[] = [];
  for (const site of client.sites) {
    const http = site.checks.find((c) => c.type === "HTTP");
    let uptimePct: number | null = null;
    let avgLatencyMs: number | null = null;
    if (http) {
      // agrégats horaires (résultats bruts purgés après 30 j) + résultats bruts pas encore agrégés
      const agg = await db.checkAggregate.aggregate({ where: { checkId: http.id, period: "HOUR", bucketStart: { gte: from, lt: to } }, _sum: { okCount: true, totalCount: true }, _avg: { avgLatencyMs: true } });
      const lastBucket = await db.checkAggregate.findFirst({ where: { checkId: http.id, period: "HOUR" }, orderBy: { bucketStart: "desc" }, select: { bucketStart: true } });
      const rawFrom = lastBucket && lastBucket.bucketStart > from ? new Date(lastBucket.bucketStart.getTime() + 3600_000) : from;
      const [rawTotal, rawOk, rawLatency] = await Promise.all([
        db.checkResult.count({ where: { checkId: http.id, checkedAt: { gte: rawFrom, lt: to } } }),
        db.checkResult.count({ where: { checkId: http.id, status: "OK", checkedAt: { gte: rawFrom, lt: to } } }),
        db.checkResult.aggregate({ where: { checkId: http.id, checkedAt: { gte: rawFrom, lt: to } }, _avg: { latencyMs: true } }),
      ]);
      const total = (agg._sum.totalCount ?? 0) + rawTotal;
      const ok = (agg._sum.okCount ?? 0) + rawOk;
      if (total > 0) uptimePct = Math.round((ok / total) * 10000) / 100;
      const lat = [agg._avg.avgLatencyMs, rawLatency._avg.latencyMs].filter((x): x is number => x !== null);
      avgLatencyMs = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null;
    }
    const incidents = await db.incident.findMany({ where: { siteId: site.id, startedAt: { gte: from, lt: to } }, orderBy: { startedAt: "asc" } });
    const lastOf = async (type: string) => {
      const c = site.checks.find((x) => x.type === type);
      if (!c) return null;
      const r = await db.checkResult.findFirst({ where: { checkId: c.id, checkedAt: { lt: to } }, orderBy: { checkedAt: "desc" }, select: { details: true } });
      return (r?.details ?? null) as Record<string, unknown> | null;
    };
    const lh = await lastOf("LIGHTHOUSE");
    const tls = await lastOf("TLS");
    const durations = incidents.map((i) => (i.resolvedAt ? Math.round((Math.min(i.resolvedAt.getTime(), to.getTime()) - i.startedAt.getTime()) / 60_000) : null));
    sites.push({
      name: site.name,
      domain: site.domain.name,
      uptimePct,
      avgLatencyMs,
      incidents: incidents.map((i, k) => ({ title: i.title, startedAt: i.startedAt.toISOString(), durationMin: durations[k] ?? null })),
      downtimeMin: incidents.filter((i) => i.severity === "CRITICAL").reduce((s, _i, k) => s + (durations[k] ?? 0), 0),
      lighthouse: typeof lh?.score === "number" ? lh.score : null,
      certDaysLeft: typeof tls?.daysLeft === "number" ? tls.daysLeft : null,
    });
  }
  const horizon = new Date(to.getTime() + 60 * 86_400_000);
  const deadlines = client.domains
    .flatMap((d) => (d.expiresAt && d.expiresAt < horizon ? [{ label: `Renouvellement du domaine ${d.name}`, date: d.expiresAt.toISOString() }] : []));
  return { client: client.legalName, month, sites, deadlines };
}
