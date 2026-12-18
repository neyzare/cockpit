import "server-only";
import { compareSemver, daysUntil } from "@cockpit/core";
import { loadThresholds } from "@cockpit/db";
import { db } from "../db";
import { clientMargins } from "./clients";
import { requireUser } from "./session";

const DAY = 86_400_000;

export async function dashboardData() {
  await requireUser();
  const now = new Date();
  const in30 = new Date(now.getTime() + 30 * DAY);
  const since30 = new Date(now.getTime() - 30 * DAY);

  const thresholds = await loadThresholds(db);
  const [sites, openIncidents, expiringDomains, latestResults, dailyAgg, latestNext, syncs, margins] = await Promise.all([
    db.site.findMany({
      orderBy: { name: "asc" },
      include: {
        client: { select: { legalName: true } },
        domain: { select: { name: true, expiresAt: true, autoRenew: true } },
        server: { select: { name: true, role: true } },
        incidents: { orderBy: { startedAt: "desc" }, take: 1, select: { title: true, startedAt: true, resolvedAt: true } },
      },
    }),
    db.incident.findMany({ where: { resolvedAt: null }, orderBy: [{ severity: "desc" }, { startedAt: "desc" }], include: { site: { select: { id: true, name: true } }, server: { select: { id: true, name: true } } } }),
    db.domain.findMany({ where: { OR: [{ expiresAt: { lt: in30 } }, { autoRenew: false }] }, orderBy: { expiresAt: "asc" }, select: { name: true, expiresAt: true, autoRenew: true } }),
    // dernier résultat de chaque check HTTP / TLS / LIGHTHOUSE
    db.checkResult.findMany({
      where: { check: { type: { in: ["HTTP", "TLS", "LIGHTHOUSE"] } }, checkedAt: { gte: new Date(now.getTime() - 8 * DAY) } },
      distinct: ["checkId"],
      orderBy: [{ checkId: "asc" }, { checkedAt: "desc" }],
      select: { siteId: true, latencyMs: true, details: true, check: { select: { type: true } } },
    }),
    db.checkAggregate.groupBy({
      by: ["bucketStart"],
      where: { period: "DAY", bucketStart: { gte: since30 }, check: { type: "HTTP" } },
      _sum: { okCount: true, totalCount: true },
      _avg: { avgLatencyMs: true },
      orderBy: { bucketStart: "asc" },
    }),
    db.setting.findUnique({ where: { key: "latestNext" } }),
    db.setting.findMany({ where: { key: { startsWith: "sync:" } } }),
    clientMargins(),
  ]);

  const bySite = new Map<string, { latency?: number | null; certDays?: number; lighthouse?: number }>();
  for (const r of latestResults) {
    const e = bySite.get(r.siteId) ?? {};
    const d = (r.details ?? {}) as Record<string, unknown>;
    if (r.check.type === "HTTP") e.latency = r.latencyMs;
    if (r.check.type === "TLS" && typeof d.daysLeft === "number") e.certDays = d.daysLeft;
    if (r.check.type === "LIGHTHOUSE" && typeof d.score === "number") e.lighthouse = d.score;
    bySite.set(r.siteId, e);
  }

  const cards = sites.map((s) => ({
    id: s.id, name: s.name, client: s.client.legalName, domain: s.domain.name, status: s.status,
    latency: bySite.get(s.id)?.latency ?? null,
    certDays: bySite.get(s.id)?.certDays ?? null,
    lighthouse: bySite.get(s.id)?.lighthouse ?? null,
    domainDays: s.domain.expiresAt ? daysUntil(s.domain.expiresAt, now) : null,
    lastIncident: s.incidents[0] ?? null,
    nextVersion: s.nextVersion,
    wrongServer: s.server.role !== "CLIENTS" ? s.server.name : null,
  }));

  const latest = (latestNext?.value as { version?: string } | null)?.version ?? null;
  const totals = [...margins.values()].reduce((t, m) => ({ revenue: t.revenue + m.revenue, cost: t.cost + m.cost, margin: t.margin + m.margin }), { revenue: 0, cost: 0, margin: 0 });

  return {
    thresholds,
    cards,
    openIncidents,
    deadlines: [
      ...expiringDomains.map((d) => ({ label: d.autoRenew ? `Domaine ${d.name}` : `Domaine ${d.name} (renouvellement auto désactivé)`, days: d.expiresAt ? daysUntil(d.expiresAt, now) : null, critical: !d.autoRenew || (d.expiresAt !== null && daysUntil(d.expiresAt, now) < thresholds.domainCritDays) })),
      ...cards.filter((c) => c.certDays !== null && c.certDays < thresholds.tlsWarnDays).map((c) => ({ label: `Certificat TLS de ${c.domain}`, days: c.certDays, critical: (c.certDays ?? 99) < thresholds.tlsCritDays })),
    ].sort((a, b) => (a.days ?? 0) - (b.days ?? 0)),
    uptime: dailyAgg.map((a) => ({ day: a.bucketStart.toISOString(), uptime: a._sum.totalCount ? Math.round(((a._sum.okCount ?? 0) / a._sum.totalCount) * 10000) / 100 : null })),
    latency: dailyAgg.map((a) => ({ day: a.bucketStart.toISOString(), value: a._avg.avgLatencyMs === null ? null : Math.round(a._avg.avgLatencyMs) })),
    lighthouse: cards.flatMap((c) => (c.lighthouse === null ? [] : [{ name: c.name, score: c.lighthouse }])),
    nextVersions: { latest, sites: cards.map((c) => ({ id: c.id, name: c.name, version: c.nextVersion, outdated: Boolean(latest && c.nextVersion && compareSemver(c.nextVersion, latest) < 0) })) },
    syncs: syncs.map((s) => ({ key: s.key.slice(5), ...(s.value as { at?: string; ok?: boolean; error?: string }) })),
    totals,
  };
}
