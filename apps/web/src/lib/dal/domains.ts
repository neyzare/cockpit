import "server-only";
import { db } from "../db";
import { requireUser } from "./session";

export async function listDomains() {
  await requireUser();
  return db.domain.findMany({
    orderBy: [{ expiresAt: "asc" }, { name: "asc" }],
    include: { client: { select: { id: true, legalName: true, ovhContactId: true } }, _count: { select: { sites: true } } },
  });
}

export async function getDomain(name: string) {
  await requireUser();
  return db.domain.findUnique({
    where: { name },
    include: {
      client: { select: { id: true, legalName: true, ovhContactId: true, emailProvider: true } },
      records: { orderBy: [{ subdomain: "asc" }, { type: "asc" }] },
      sites: { select: { id: true, name: true } },
    },
  });
}

export async function listOrders() {
  await requireUser();
  return db.domainOrder.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { client: { select: { legalName: true } } } });
}

/** Titulaire = client ? null si on ne peut pas encore le savoir. */
export function ownerMatches(d: { registrar: string; ownerContactId: string | null; client: { ovhContactId: string | null } | null }) {
  if (d.registrar !== "OVH" || !d.client || !d.client.ovhContactId || !d.ownerContactId) return null;
  return d.client.ovhContactId === d.ownerContactId;
}
