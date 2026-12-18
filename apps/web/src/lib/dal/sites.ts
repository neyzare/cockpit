import "server-only";
import { db } from "../db";
import { requireUser } from "./session";

export async function listSites() {
  await requireUser();
  return db.site.findMany({
    orderBy: { name: "asc" },
    include: {
      client: { select: { id: true, legalName: true } },
      domain: { select: { name: true, expiresAt: true, autoRenew: true } },
      server: { select: { name: true, role: true } },
      checks: { select: { type: true, status: true, lastMessage: true, lastRunAt: true } },
      incidents: { where: { resolvedAt: null }, select: { id: true, title: true, severity: true } },
    },
  });
}

export async function getSite(id: string) {
  await requireUser();
  return db.site.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, legalName: true } },
      domain: { select: { name: true } },
      server: { select: { id: true, name: true, role: true, ipv4: true } },
      checks: { orderBy: { type: "asc" } },
      deployments: { orderBy: { startedAt: "desc" }, take: 20 },
      incidents: { orderBy: { startedAt: "desc" }, take: 20 },
      maintenance: { where: { endsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" } },
    },
  });
}

/** Temps de réponse des dernières 24 h (check HTTP). */
export async function latencySeries(siteId: string) {
  await requireUser();
  const rows = await db.checkResult.findMany({
    where: { siteId, check: { type: "HTTP" }, checkedAt: { gte: new Date(Date.now() - 24 * 3600_000) } },
    orderBy: { checkedAt: "asc" },
    select: { checkedAt: true, latencyMs: true, status: true },
  });
  return rows.map((r) => ({ t: r.checkedAt.toISOString(), ms: r.latencyMs, ok: r.status === "OK" }));
}
