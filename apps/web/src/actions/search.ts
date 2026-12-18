"use server";
import { z } from "zod";
import { defineAction } from "@/lib/action";
import { db } from "@/lib/db";

export interface SearchHit { kind: "Client" | "Domaine" | "Site"; label: string; href: string }

export const search = defineAction({ name: "search", schema: z.object({ q: z.string().trim().min(2).max(100) }), audit: false }, async ({ q }) => {
  const contains = { contains: q, mode: "insensitive" as const };
  const [clients, domains, sites] = await Promise.all([
    db.client.findMany({ where: { OR: [{ legalName: contains }, { siren: { startsWith: q } }, { contactEmail: contains }] }, take: 5, select: { id: true, legalName: true } }),
    db.domain.findMany({ where: { name: contains }, take: 5, select: { name: true } }),
    db.site.findMany({ where: { OR: [{ name: contains }, { domain: { name: contains } }] }, take: 5, select: { id: true, name: true } }),
  ]);
  return [
    ...clients.map((c): SearchHit => ({ kind: "Client", label: c.legalName, href: `/clients/${c.id}` })),
    ...domains.map((d): SearchHit => ({ kind: "Domaine", label: d.name, href: `/domains/${d.name}` })),
    ...sites.map((s): SearchHit => ({ kind: "Site", label: s.name, href: `/sites/${s.id}` })),
  ];
});
