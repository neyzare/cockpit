import { Card, PageHeader } from "@/components/ui";
import { requirePageUser } from "@/lib/dal/session";
import { ClientForm } from "../client-form";

export const metadata = { title: "Nouveau client" };

export default async function NewClientPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requirePageUser();
  const personal = (await searchParams).status === "PERSONAL";
  return (
    <>
      <PageHeader title={personal ? "Ma fiche personnelle" : "Nouveau client"} />
      <Card><ClientForm client={personal ? { status: "PERSONAL" } : undefined} /></Card>
    </>
  );
}
