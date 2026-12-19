"use client";
import { useRouter } from "next/navigation";
import { createClient, updateClient } from "@/actions/clients";
import { ActionForm } from "@/components/forms";
import { Field, Select } from "@/components/ui";

type Client = Partial<Record<"id" | "legalName" | "siren" | "siret" | "legalForm" | "contactFirstName" | "contactLastName" | "contactEmail" | "contactPhone" | "addressLine" | "postalCode" | "city" | "country" | "notes" | "status" | "emailProvider", string | null>>;

export function ClientForm({ client }: { client?: Client }) {
  const router = useRouter();
  const v = (k: keyof Client) => client?.[k] ?? undefined;
  return (
    <ActionForm action={client?.id ? updateClient : createClient} extra={client?.id ? { id: client.id } : undefined}
      success="Enregistré." onSuccess={(d) => { if (!client?.id) router.push(`/clients/${(d as { id: string }).id}`); }}
      className="grid grid-cols-2 gap-3">
      <Field label="Raison sociale" name="legalName" defaultValue={v("legalName")} required />
      <Field label="Forme juridique" name="legalForm" defaultValue={v("legalForm")} hint="SARL, SAS, EI… (requis pour acheter un domaine)" />
      <Field label="SIREN" name="siren" defaultValue={v("siren")} inputMode="numeric" pattern="\d{9}" hint="Le client est titulaire de ses domaines" />
      <Field label="SIRET" name="siret" defaultValue={v("siret")} inputMode="numeric" pattern="\d{14}" />
      <Field label="Prénom du contact" name="contactFirstName" defaultValue={v("contactFirstName")} required />
      <Field label="Nom du contact" name="contactLastName" defaultValue={v("contactLastName")} required />
      <Field label="Email" name="contactEmail" type="email" defaultValue={v("contactEmail")} required />
      <Field label="Téléphone (format international)" name="contactPhone" defaultValue={v("contactPhone")} placeholder="+33.612345678" />
      <Field label="Adresse" name="addressLine" defaultValue={v("addressLine")} required />
      <div className="grid grid-cols-[1fr_2fr_80px] gap-3">
        <Field label="Code postal" name="postalCode" defaultValue={v("postalCode")} required />
        <Field label="Ville" name="city" defaultValue={v("city")} required />
        <Field label="Pays" name="country" defaultValue={v("country") ?? "FR"} maxLength={2} />
      </div>
      <Select label="Statut" name="status" defaultValue={v("status") ?? "PROSPECT"}>
        <option value="PERSONAL">Personnel (à moi)</option><option value="PROSPECT">Prospect</option><option value="ACTIVE">Actif</option><option value="SUSPENDED">Suspendu</option><option value="TERMINATED">Résilié</option>
      </Select>
      <Select label="Messagerie" name="emailProvider" defaultValue={v("emailProvider") ?? "NONE"}>
        <option value="NONE">Aucune</option><option value="OVH">OVHcloud</option><option value="ZOHO">Zoho</option><option value="GOOGLE">Google Workspace</option>
      </Select>
      <div className="col-span-2 flex flex-col gap-1">
        <label htmlFor="notes" className="text-xs text-muted">Notes</label>
        <textarea id="notes" name="notes" defaultValue={v("notes")} rows={3} className="rounded-md border border-line bg-bg px-2.5 py-1.5" />
      </div>
    </ActionForm>
  );
}
