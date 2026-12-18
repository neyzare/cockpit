import "server-only";
import { monthlyMargin } from "@cockpit/core";
import { db } from "../db";
import { requireUser } from "./session";

/** Marge mensuelle de chaque client : abonnement - (part du VPS + domaines / 12). */
export async function clientMargins(clientIds?: string[]) {
  await requireUser();
  const [clients, siteCounts] = await Promise.all([
    db.client.findMany({
      where: clientIds ? { id: { in: clientIds } } : { status: { in: ["ACTIVE", "SUSPENDED"] } },
      select: {
        id: true,
        subscription: { select: { monthlyPriceCents: true, endedAt: true } },
        sites: { select: { server: { select: { id: true, monthlyCostCents: true } } } },
        domains: { select: { renewPriceCents: true } },
      },
    }),
    db.site.groupBy({ by: ["serverId"], _count: true }),
  ]);
  const perServer = new Map(siteCounts.map((s) => [s.serverId, s._count]));
  return new Map(clients.map((c) => [c.id, monthlyMargin({
    monthlyPriceCents: c.subscription && !c.subscription.endedAt ? c.subscription.monthlyPriceCents : 0,
    sites: c.sites.map((s) => ({ serverMonthlyCostCents: s.server.monthlyCostCents, sitesOnServer: perServer.get(s.server.id) ?? 1 })),
    domainsRenewCents: c.domains.map((d) => d.renewPriceCents ?? 0),
  })]));
}

export async function listClients(q?: string) {
  await requireUser();
  return db.client.findMany({
    where: q ? { OR: [{ legalName: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }] } : undefined,
    orderBy: { legalName: "asc" },
    select: { id: true, legalName: true, city: true, status: true, subscription: { select: { plan: true, monthlyPriceCents: true } }, _count: { select: { sites: true, domains: true } } },
  });
}

export async function getClient(id: string) {
  await requireUser();
  return db.client.findUnique({
    where: { id },
    include: {
      subscription: true,
      domains: { orderBy: { name: "asc" } },
      sites: { include: { domain: { select: { name: true } }, server: { select: { name: true, role: true } } } },
      reports: { orderBy: { month: "desc" }, take: 12 },
    },
  });
}

export async function clientIncidents(clientId: string) {
  await requireUser();
  return db.incident.findMany({ where: { site: { clientId } }, orderBy: { startedAt: "desc" }, take: 50, include: { site: { select: { name: true } } } });
}

export async function clientHistory(clientId: string) {
  await requireUser();
  const client = await db.client.findUnique({ where: { id: clientId }, select: { domains: { select: { id: true } }, sites: { select: { id: true } } } });
  const ids = [clientId, ...(client?.domains.map((d) => d.id) ?? []), ...(client?.sites.map((s) => s.id) ?? [])];
  return db.auditLog.findMany({ where: { targetId: { in: ids } }, orderBy: { at: "desc" }, take: 100 });
}
