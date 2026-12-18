import { Card, PageHeader } from "@/components/ui";
import { requirePageUser } from "@/lib/dal/session";
import { ClientForm } from "../client-form";

export const metadata = { title: "Nouveau client" };

export default async function NewClientPage() {
  await requirePageUser();
  return (
    <>
      <PageHeader title="Nouveau client" />
      <Card><ClientForm /></Card>
    </>
  );
}
