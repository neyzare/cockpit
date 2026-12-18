import { Card, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";
import { getSetting } from "@/lib/settings";
import { env } from "@/env";
import { DomainPurchase } from "./purchase";

export const metadata = { title: "Rechercher un domaine" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ clientId?: string }> }) {
  await requirePageUser();
  const { clientId } = await searchParams;
  const clients = await db.client.findMany({ where: { status: { not: "TERMINATED" } }, orderBy: { legalName: "asc" }, select: { id: true, legalName: true, siren: true } });
  const limit = await getSetting("spendLimitCents");
  return (
    <>
      <PageHeader title="Rechercher et acheter un domaine" subtitle={`Plafond mensuel : ${(limit / 100).toFixed(2)} € · ${env.DRY_RUN ? "mode dry-run (aucun paiement)" : "achats RÉELS"}`} />
      <Card><DomainPurchase clients={clients} defaultClientId={clientId} /></Card>
    </>
  );
}
