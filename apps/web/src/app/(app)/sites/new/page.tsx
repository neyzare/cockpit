import { Card, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";
import { NewSiteForm } from "./new-site-form";

export const metadata = { title: "Nouveau site" };

export default async function NewSitePage({ searchParams }: { searchParams: Promise<{ clientId?: string }> }) {
  await requirePageUser();
  const { clientId } = await searchParams;
  const [clients, domains, servers] = await Promise.all([
    db.client.findMany({ where: { status: { not: "TERMINATED" } }, orderBy: { legalName: "asc" }, select: { id: true, legalName: true, status: true } }),
    db.domain.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, clientId: true } }),
    db.server.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, role: true, coolifyServerUuid: true } }),
  ]);
  return (
    <>
      <PageHeader title="Nouveau site" subtitle="Depuis le dépôt modèle Next.js, ou rattachement d'une application Coolify existante" />
      <Card><NewSiteForm clients={clients} domains={domains} servers={servers} defaultClientId={clientId} /></Card>
    </>
  );
}
