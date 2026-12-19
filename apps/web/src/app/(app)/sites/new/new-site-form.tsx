"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createSite, listCoolifyApps } from "@/actions/sites";
import { ActionForm } from "@/components/forms";
import { ActionMessage, useAction } from "@/components/use-action";
import { Alert, Button, Field, Select } from "@/components/ui";

export function NewSiteForm({ clients, domains, servers, defaultClientId }: {
  clients: { id: string; legalName: string; status: string }[];
  domains: { id: string; name: string; clientId: string | null }[];
  servers: { id: string; name: string; role: string | null; coolifyServerUuid: string | null }[];
  defaultClientId?: string;
}) {
  const router = useRouter();
  clients = [...clients].sort((a, b) => Number(b.status === "PERSONAL") - Number(a.status === "PERSONAL"));
  const [mode, setMode] = useState<"new" | "link">("new");
  const [clientId, setClientId] = useState(defaultClientId ?? clients[0]?.id ?? "");
  const [serverId, setServerId] = useState(servers.find((s) => s.role === "CLIENTS")?.id ?? servers[0]?.id ?? "");
  const apps = useAction(listCoolifyApps, { refresh: false });
  const server = servers.find((s) => s.id === serverId);
  const freeDomains = domains.filter((d) => !d.clientId || d.clientId === clientId);

  return (
    <ActionForm action={createSite} submit={mode === "new" ? "Créer et déployer" : "Rattacher"} extra={{ mode }}
      onSuccess={(d) => router.push(`/sites/${(d as { id: string }).id}`)} className="grid grid-cols-2 gap-3">
      <div className="col-span-2 flex gap-4" role="radiogroup" aria-label="Mode">
        <label className="flex items-center gap-2"><input type="radio" checked={mode === "new"} onChange={() => setMode("new")} /> Nouveau site depuis le dépôt modèle</label>
        <label className="flex items-center gap-2"><input type="radio" checked={mode === "link"} onChange={() => { setMode("link"); void apps.run({}); }} /> Rattacher une app Coolify existante</label>
      </div>
      <Field label="Nom du site" name="name" required />
      <Select label="Client" name="clientId" required value={clientId} onChange={(e) => setClientId(e.target.value)}>
        {clients.length === 0 && <option value="">Aucun client : crée-en un d&apos;abord</option>}
        {clients.map((c) => <option key={c.id} value={c.id}>{c.status === "PERSONAL" ? `Personnel (à moi) : ${c.legalName}` : c.legalName}</option>)}
      </Select>
      {!clients.some((c) => c.status === "PERSONAL") && <p className="col-span-2 text-xs text-muted">Site à toi ? <Link href="/clients/new?status=PERSONAL" className="underline">Crée ta fiche personnelle</Link> puis choisis-la comme client.</p>}
      <Select label="Domaine" name="domainId" required>
        {freeDomains.length === 0 && <option value="">Aucun domaine libre pour ce client : ajoute-le d&apos;abord</option>}
        {freeDomains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </Select>
      <Select label="Serveur" name="serverId" required value={serverId} onChange={(e) => setServerId(e.target.value)}>
        {servers.length === 0 && <option value="">Aucun serveur : lance une synchronisation d&apos;abord</option>}
        {servers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.role !== "CLIENTS" ? " (non « clients »)" : ""}</option>)}
      </Select>
      {server && server.role !== "CLIENTS" && <div className="col-span-2"><Alert>Ce serveur n&apos;est pas étiqueté « clients » : les sites clients doivent être sur le VPS dédié.</Alert></div>}
      {mode === "new" ? (
        <>
          <Field label="Dépôt Git (https)" name="repoUrl" placeholder="https://github.com/moi/site-resto" />
          <Field label="Branche" name="branch" defaultValue="main" />
          <div className="col-span-2 flex flex-col gap-1">
            <label htmlFor="envs" className="text-xs text-muted">Variables d&apos;environnement (KEY=VALUE, une par ligne)</label>
            <textarea id="envs" name="envs" rows={4} className="rounded-md border border-line bg-bg px-2.5 py-1.5 font-mono text-xs" />
          </div>
        </>
      ) : (
        <div className="col-span-2 flex items-end gap-2">
          <Select label="Application Coolify" name="coolifyAppUuid">
            {apps.result?.ok && apps.result.data.map((a) => <option key={a.uuid} value={a.uuid}>{a.name} {a.fqdn ? `(${a.fqdn})` : ""}</option>)}
          </Select>
          <Button type="button" onClick={() => void apps.run({})} disabled={apps.pending}>Recharger</Button>
          <ActionMessage result={apps.result?.ok ? null : apps.result} />
        </div>
      )}
      <Field label="Mot-clé attendu dans la page" name="keyword" placeholder="Nom du restaurant" />
      <Field label="IPv4 attendue (vide = IP du serveur)" name="expectedIpv4" />
      <label className="col-span-2 flex items-center gap-2"><input type="checkbox" name="hasContactForm" /> Le site a un formulaire (politique de confidentialité exigée)</label>
    </ActionForm>
  );
}
