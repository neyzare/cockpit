"use client";
import { useState } from "react";
import { RECORD_TYPES } from "@cockpit/core/constants";
import type { DiffLine, DnsOp } from "@cockpit/core";
import { revealAuthCode } from "@/actions/domains";
import { applyDnsChange, previewDnsChange, previewEmailTemplate, previewPointToServer } from "@/actions/dns";
import { DangerConfirm } from "@/components/forms";
import { ActionMessage, useAction } from "@/components/use-action";
import { Alert, Badge, Button, Card, Field, Select } from "@/components/ui";
import type { ActionResult } from "@/lib/action";

type Rec = { id: string; subdomain: string; type: string; target: string; ttl: number | null };
type Preview = { ops: DnsOp[]; diff: DiffLine[]; hash: string; warning?: string | null; notes?: string[] };

export function LinkClient({ action, domain, clients, current }: {
  action: (i: { domain: string; clientId: string | null }) => Promise<ActionResult<unknown>>;
  domain: string; clients: { id: string; legalName: string }[]; current: string | null;
}) {
  const { run, pending, result } = useAction(action);
  return (
    <div className="flex items-end gap-2">
      <Select label="Client rattaché" name="clientId" defaultValue={current ?? ""} onChange={(e) => void run({ domain, clientId: e.target.value || null })} disabled={pending}>
        <option value="">Aucun</option>
        {clients.map((c) => <option key={c.id} value={c.id}>{c.legalName}</option>)}
      </Select>
      <ActionMessage result={result} success="Enregistré." />
    </div>
  );
}

export function AuthCode({ domain }: { domain: string }) {
  const { run, pending, result } = useAction(revealAuthCode, { refresh: false });
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted">Code de transfert (AUTH) : à remettre au client s&apos;il part. Ré-authentification exigée, action journalisée.</p>
      {result?.ok ? <code className="rounded bg-panel-2 p-2 font-mono select-all">{result.data.code}</code> : (
        <Button onClick={() => void run({ domain })} disabled={pending}>{pending ? "…" : "Afficher le code AUTH"}</Button>
      )}
      <ActionMessage result={result?.ok ? null : result} />
    </div>
  );
}

function DiffView({ p }: { p: Preview }) {
  return (
    <div className="flex flex-col gap-2">
      {p.warning && <Alert>{p.warning}</Alert>}
      {p.notes?.map((n) => <p key={n} className="text-xs text-muted">{n}</p>)}
      <pre className="max-h-80 overflow-auto rounded bg-bg p-3 font-mono text-xs leading-5">
        {p.diff.map((l, i) => (
          <div key={i}>
            {l.before && <div className="text-crit">- {l.before}</div>}
            {l.after && <div className="text-ok">+ {l.after}</div>}
          </div>
        ))}
      </pre>
    </div>
  );
}

export function DnsEditor({ domain, records, servers, defaultMail }: {
  domain: string; records: Rec[]; servers: { id: string; name: string; role: string | null; ipv4: string | null }[]; defaultMail: string;
}) {
  const [pending, setPending] = useState<DnsOp[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [editing, setEditing] = useState<Rec | null>(null);
  const onPreview = { refresh: false, onSuccess: (p: Preview) => setPreview(p) };
  const pv = useAction(previewDnsChange, onPreview);
  const pt = useAction(previewPointToServer, onPreview);
  const pe = useAction(previewEmailTemplate, onPreview);
  const [applied, setApplied] = useState<string | null>(null);
  const deleted = new Set(pending.flatMap((o) => (o.op === "delete" ? [o.externalId] : [])));

  const addOp = (form: HTMLFormElement) => {
    const f = new FormData(form);
    const record = { subdomain: String(f.get("subdomain") ?? ""), type: String(f.get("type")) as "A", target: String(f.get("target")), ttl: f.get("ttl") ? Number(f.get("ttl")) : null };
    setPending((p) => [...p, editing ? { op: "update", externalId: editing.id, record } : { op: "create", record }]);
    setEditing(null);
    form.reset();
  };

  return (
    <Card title={`Zone DNS (${records.length} enregistrements)`}>
      <table>
        <thead><tr><th>Nom</th><th>Type</th><th>Valeur</th><th>TTL</th><th></th></tr></thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.id} className={deleted.has(r.id) ? "line-through opacity-50" : ""}>
              <td className="font-mono">{r.subdomain || "@"}</td><td><Badge>{r.type}</Badge></td><td className="max-w-md break-all font-mono text-xs">{r.target}</td><td>{r.ttl ?? "-"}</td>
              <td className="whitespace-nowrap text-right">
                {["A", "AAAA", "CNAME", "MX", "TXT", "CAA"].includes(r.type) && <Button variant="ghost" onClick={() => setEditing(r)}>Modifier</Button>}
                <Button variant="ghost" onClick={() => setPending((p) => [...p, { op: "delete", externalId: r.id }])}>Supprimer</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <form key={editing?.id ?? "new"} className="mt-4 grid grid-cols-[1fr_110px_2fr_100px_auto] items-end gap-2" onSubmit={(e) => { e.preventDefault(); addOp(e.currentTarget); }}>
        <Field label="Sous-domaine (vide = @)" name="subdomain" defaultValue={editing?.subdomain} />
        <Select label="Type" name="type" defaultValue={editing?.type ?? "A"}>{RECORD_TYPES.map((t) => <option key={t}>{t}</option>)}</Select>
        <Field label="Valeur" name="target" defaultValue={editing?.target} required />
        <Field label="TTL" name="ttl" type="number" min={60} defaultValue={editing?.ttl ?? 3600} />
        <Button type="submit">{editing ? "Modifier" : "Ajouter"}</Button>
      </form>

      {pending.length > 0 && (
        <div className="mt-4 flex items-center gap-3">
          <span>{pending.length} modification(s) en attente</span>
          <Button variant="primary" disabled={pv.pending} onClick={() => void pv.run({ domain, ops: pending })}>Prévisualiser le diff</Button>
          <Button variant="ghost" onClick={() => { setPending([]); setPreview(null); }}>Annuler</Button>
          <ActionMessage result={pv.result?.ok ? null : pv.result} />
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4">
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void pt.run({ domain, serverId: String(new FormData(e.currentTarget).get("serverId")) }); }}>
          <Select label="Pointer vers mon VPS (A/AAAA sur @ et www)" name="serverId">
            {servers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.ipv4 ?? "sans IPv4"}){s.role !== "CLIENTS" ? " - non « clients »" : ""}</option>)}
          </Select>
          <Button type="submit" disabled={pt.pending || servers.length === 0}>Prévisualiser</Button>
          <ActionMessage result={pt.result?.ok ? null : pt.result} />
        </form>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void pe.run({ domain, provider: String(f.get("provider")) as "OVH", dkimSelector: String(f.get("dkimSelector")), dkimValue: String(f.get("dkimValue")), dmarcRua: String(f.get("dmarcRua")) });
        }}>
          <Select label="Modèle email" name="provider" defaultValue={defaultMail === "NONE" ? "OVH" : defaultMail}>
            <option value="OVH">OVHcloud</option><option value="ZOHO">Zoho</option><option value="GOOGLE">Google Workspace</option>
          </Select>
          <Field label="Sélecteur DKIM" name="dkimSelector" />
          <Field label="Valeur DKIM" name="dkimValue" />
          <Field label="Rapports DMARC (email)" name="dmarcRua" type="email" />
          <Button type="submit" disabled={pe.pending}>Prévisualiser</Button>
          <ActionMessage result={pe.result?.ok ? null : pe.result} />
        </form>
      </div>

      {preview && (
        <div className="mt-6 rounded-md border border-warn/40 p-4">
          <h3 className="mb-2 font-semibold">Diff avant / après</h3>
          <DiffView p={preview} />
          <div className="mt-3">
            <DangerConfirm action={applyDnsChange} input={{ domain, ops: preview.ops, hash: preview.hash }} expected={domain}
              label={`Appliquer ${preview.ops.length} modification(s)`} description={<DiffView p={preview} />}
              onSuccess={(r) => { setPending([]); setPreview(null); setApplied(r.dryRun ? "Simulé (dry-run) : rien n'a été envoyé à OVH." : `${r.applied} modification(s) appliquée(s), zone rafraîchie.`); }} />
          </div>
        </div>
      )}
      {applied && <div className="mt-3"><Alert tone="ok">{applied}</Alert></div>}
    </Card>
  );
}
