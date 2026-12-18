import { computeMonthlyReport, monthRange } from "@cockpit/db";
import type { Deps } from "../deps.ts";

/**
 * Agrégats horaires et journaliers (rejoués sur 3 jours : idempotent), puis purge des résultats
 * bruts et métriques de plus de 30 jours. Les rapports mensuels s'appuient sur les agrégats.
 */
export async function aggregateAndPurge(deps: Deps) {
  const since = new Date(deps.now().getTime() - 3 * 86_400_000);
  const cutoff = new Date(deps.now().getTime() - 30 * 86_400_000);
  for (const [period, unit] of [["HOUR", "hour"], ["DAY", "day"]] as const) {
    await deps.db.$executeRaw`
      INSERT INTO "CheckAggregate" ("checkId", "period", "bucketStart", "okCount", "totalCount", "avgLatencyMs")
      SELECT "checkId", ${period}::"AggregatePeriod", date_trunc(${unit}, "checkedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
             count(*) FILTER (WHERE status = 'OK'), count(*) FILTER (WHERE status <> 'UNKNOWN'), round(avg("latencyMs"))::int
      FROM "CheckResult"
      WHERE "checkedAt" >= ${since} AND "checkedAt" < date_trunc(${unit}, now())
      GROUP BY 1, 3
      ON CONFLICT ("checkId", "period", "bucketStart")
      DO UPDATE SET "okCount" = EXCLUDED."okCount", "totalCount" = EXCLUDED."totalCount", "avgLatencyMs" = EXCLUDED."avgLatencyMs"`;
  }
  const results = await deps.db.checkResult.deleteMany({ where: { checkedAt: { lt: cutoff } } });
  const metrics = await deps.db.serverMetric.deleteMany({ where: { measuredAt: { lt: cutoff } } });
  return { purgedResults: results.count, purgedMetrics: metrics.count };
}

/** 1er du mois : fige les chiffres du mois écoulé pour chaque client actif (l'envoi reste manuel, en un clic). */
export async function prepareMonthlyReports(deps: Deps) {
  const now = deps.now();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const month = prev.toISOString().slice(0, 7);
  const clients = await deps.db.client.findMany({ where: { status: "ACTIVE", sites: { some: {} } }, select: { id: true } });
  for (const c of clients) {
    const summary = await computeMonthlyReport(deps.db, c.id, month);
    const m = monthRange(month).from;
    await deps.db.monthlyReport.upsert({ where: { clientId_month: { clientId: c.id, month: m } }, create: { clientId: c.id, month: m, summary: summary as object }, update: { summary: summary as object } });
  }
  return clients.length;
}
