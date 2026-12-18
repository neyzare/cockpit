import Link from "next/link";
import { notFound } from "next/navigation";
import { formatEuros, idSchema } from "@cockpit/core";
import { upsertSubscription } from "@/actions/clients";
import { sendMonthlyReport } from "@/actions/reports";
import { ActionButton, ActionForm } from "@/components/forms";
import { Alert, Badge, ButtonLink, Card, Dl, Empty, Field, PageHeader, StatusDot, fmtDate, fmtDateTime } from "@/components/ui";
import { clientHistory, clientIncidents, clientMargins, getClient } from "@/lib/dal/clients";
import { requirePageUser } from "@/lib/dal/session";
import { ClientForm } from "../client-form";

const TABS = [["overview", "Synthèse"], ["domains", "Domaines"], ["sites", "Sites"], ["incidents", "Incidents"], ["contract", "Contrat"], ["reports", "Rapports"], ["history", "Historique"], ["edit", "Modifier"]] as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : undefined);

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  await requirePageUser();
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  if (!idSchema.safeParse(id).success) notFound();
  const client = await getClient(id);
  if (!client) notFound();
  const margin = (await clientMargins([id])).get(id);
  const sub = client.subscription;
  const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);

  return (
    <>
      <PageHeader title={client.legalName} subtitle={[client.legalForm, client.siren && `SIREN ${client.siren}`, client.city].filter(Boolean).join(" · ")} />
      <nav aria-label="Onglets" className="mb-4 flex gap-1 border-b border-line">
        {TABS.map(([key, label]) => (
          <Link key={key} href={`?tab=${key}`} aria-current={tab === key ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`}>{label}</Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="grid grid-cols-2 gap-4">
          <Card title="Contact">
            <Dl items={[["Contact", `${client.contactFirstName} ${client.contactLastName}`], ["Email", client.contactEmail], ["Téléphone", client.contactPhone], ["Adresse", `${client.addressLine}, ${client.postalCode} ${client.city}`], ["Messagerie", client.emailProvider], ["Notes", client.notes]]} />
          </Card>
          <Card title="Rentabilité mensuelle">
            {margin ? <Dl items={[["Revenu récurrent", formatEuros(margin.revenue)], ["Coût réel (VPS + domaines)", formatEuros(margin.cost)], ["Marge", <span key="m" className={margin.margin < 0 ? "text-crit" : "text-ok"}>{formatEuros(margin.margin)}</span>]]} /> : <Empty>Pas d&apos;abonnement.</Empty>}
          </Card>
          {!client.siren && <Alert>SIREN manquant : impossible d&apos;acheter un domaine au nom du client.</Alert>}
        </div>
      )}

      {tab === "domains" && (
        <Card title="Domaines" actions={<ButtonLink href={`/domains/search?clientId=${id}`}>Acheter un domaine</ButtonLink>}>
          {client.domains.length === 0 ? <Empty>Aucun domaine.</Empty> : (
            <table><thead><tr><th>Domaine</th><th>Expiration</th><th>Renouvellement auto</th></tr></thead><tbody>
              {client.domains.map((d) => (
                <tr key={d.id}><td><Link className="text-accent" href={`/domains/${d.name}`}>{d.name}</Link></td><td>{fmtDate(d.expiresAt)}</td><td>{d.autoRenew ? <Badge tone="ok">Activé</Badge> : <Badge tone="crit">Désactivé</Badge>}</td></tr>
              ))}
            </tbody></table>
          )}
        </Card>
      )}

      {tab === "sites" && (
        <Card title="Sites" actions={<ButtonLink href={`/sites/new?clientId=${id}`}>Nouveau site</ButtonLink>}>
          {client.sites.length === 0 ? <Empty>Aucun site.</Empty> : (
            <table><thead><tr><th></th><th>Site</th><th>Domaine</th><th>Serveur</th></tr></thead><tbody>
              {client.sites.map((s) => (
                <tr key={s.id}><td><StatusDot status={s.status} /></td><td><Link className="text-accent" href={`/sites/${s.id}`}>{s.name}</Link></td><td>{s.domain.name}</td>
                  <td>{s.server.name} {s.server.role !== "CLIENTS" && <Badge tone="warn">serveur non « clients »</Badge>}</td></tr>
              ))}
            </tbody></table>
          )}
        </Card>
      )}

      {tab === "incidents" && <IncidentsTab clientId={id} />}

      {tab === "contract" && (
        <Card title="Abonnement et contrat de maintenance">
          <ActionForm action={upsertSubscription} extra={{ clientId: id }} success="Enregistré." className="grid grid-cols-3 gap-3">
            <Field label="Formule" name="plan" defaultValue={sub?.plan} required />
            <Field label="Prix mensuel (centimes)" name="monthlyPriceCents" type="number" min={0} defaultValue={sub?.monthlyPriceCents} required />
            <Field label="Début" name="startedAt" type="date" defaultValue={iso(sub?.startedAt)} required />
            <Field label="Signature du contrat" name="contractSignedAt" type="date" defaultValue={iso(sub?.contractSignedAt)} />
            <Field label="Engagement (mois)" name="commitmentMonths" type="number" min={0} max={60} defaultValue={sub?.commitmentMonths ?? 12} />
            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2"><input type="checkbox" name="reversibilityClause" defaultChecked={sub?.reversibilityClause ?? true} /> Clause de réversibilité</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="gdprProcessorAddendum" defaultChecked={sub?.gdprProcessorAddendum ?? false} /> Avenant sous-traitance RGPD</label>
            </div>
          </ActionForm>
          {client.sites.some((s) => s.hasContactForm) && !sub?.gdprProcessorAddendum && (
            <div className="mt-3"><Alert>Un site de ce client collecte des données (formulaire) : prévoir la mention de sous-traitance RGPD au contrat.</Alert></div>
          )}
        </Card>
      )}

      {tab === "reports" && (
        <Card title="Rapports mensuels" actions={<ButtonLink href={`/api/reports/${id}/${lastMonth}`} target="_blank">Aperçu PDF ({lastMonth})</ButtonLink>}>
          <div className="mb-4 flex items-center gap-3">
            <ActionButton action={sendMonthlyReport} input={{ clientId: id, month: lastMonth }} variant="primary" success="Rapport envoyé." confirm={`Envoyer le rapport ${lastMonth} à ${client.contactEmail} ?`}>
              Envoyer le rapport {lastMonth} à {client.contactEmail}
            </ActionButton>
          </div>
          {client.reports.length === 0 ? <Empty>Aucun rapport généré.</Empty> : (
            <table><thead><tr><th>Mois</th><th>Envoyé</th><th></th></tr></thead><tbody>
              {client.reports.map((r) => {
                const m = r.month.toISOString().slice(0, 7);
                return <tr key={r.id}><td>{m}</td><td>{r.sentAt ? `${fmtDateTime(r.sentAt)} à ${r.sentTo}` : "Non envoyé"}</td><td><a className="text-accent" href={`/api/reports/${id}/${m}`} target="_blank" rel="noreferrer">PDF</a></td></tr>;
              })}
            </tbody></table>
          )}
        </Card>
      )}

      {tab === "history" && <HistoryTab clientId={id} />}
      {tab === "edit" && <Card title="Modifier"><ClientForm client={client} /></Card>}
    </>
  );
}

async function IncidentsTab({ clientId }: { clientId: string }) {
  const incidents = await clientIncidents(clientId);
  return (
    <Card title="Incidents">
      {incidents.length === 0 ? <Empty>Aucun incident.</Empty> : (
        <table><thead><tr><th>Site</th><th>Incident</th><th>Début</th><th>Fin</th></tr></thead><tbody>
          {incidents.map((i) => <tr key={i.id}><td>{i.site?.name}</td><td><Badge tone={i.severity === "CRITICAL" ? "crit" : "warn"}>{i.severity === "CRITICAL" ? "Critique" : "Avert."}</Badge> {i.title}</td><td>{fmtDateTime(i.startedAt)}</td><td>{i.resolvedAt ? fmtDateTime(i.resolvedAt) : <Badge tone="crit">En cours</Badge>}</td></tr>)}
        </tbody></table>
      )}
    </Card>
  );
}

async function HistoryTab({ clientId }: { clientId: string }) {
  const logs = await clientHistory(clientId);
  return (
    <Card title="Historique (journal d'audit)">
      {logs.length === 0 ? <Empty>Aucune action enregistrée.</Empty> : (
        <table><thead><tr><th>Date</th><th>Action</th><th>Résultat</th></tr></thead><tbody>
          {logs.map((l) => <tr key={String(l.id)}><td>{fmtDateTime(l.at)}</td><td className="font-mono text-xs">{l.action}</td><td><Badge tone={l.result === "SUCCESS" ? "ok" : "crit"}>{l.result}</Badge></td></tr>)}
        </tbody></table>
      )}
    </Card>
  );
}
