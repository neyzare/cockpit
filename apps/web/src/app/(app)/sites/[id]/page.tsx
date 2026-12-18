import Link from "next/link";
import { notFound } from "next/navigation";
import { idSchema } from "@cockpit/core";
import { redeploySite, toggleCheck, updateSiteMonitoring } from "@/actions/sites";
import { saveMaintenanceWindow, deleteMaintenanceWindow } from "@/actions/settings";
import { LatencyChart } from "@/components/charts";
import { ActionButton, ActionForm } from "@/components/forms";
import { Alert, Badge, Card, Dl, Empty, Field, PageHeader, StatusDot, fmtAgo, fmtDateTime, statusTone } from "@/components/ui";
import { getSite, latencySeries } from "@/lib/dal/sites";
import { requirePageUser } from "@/lib/dal/session";
import { EnvVars } from "./env-vars";

const CHECK_LABELS: Record<string, string> = {
  HTTP: "Disponibilité HTTP(S)", KEYWORD: "Mot-clé dans la page", TLS: "Certificat TLS", DNS: "Résolution DNS", DOMAIN_EXPIRY: "Expiration du domaine",
  SECURITY_HEADERS: "En-têtes de sécurité", LIGHTHOUSE: "Lighthouse (mobile)", REDIRECTS: "Redirections et contenu mixte",
  LEGAL_NOTICE: "Mentions légales / confidentialité", EMAIL_DNS: "SPF / DMARC", NEXT_VERSION: "Version de Next.js",
};
const DEP_TONE = { QUEUED: "muted", IN_PROGRESS: "accent", FINISHED: "ok", FAILED: "crit", CANCELLED: "muted" } as const;

export default async function SitePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  const site = await getSite(id);
  if (!site) notFound();
  const latency = await latencySeries(id);

  return (
    <>
      <PageHeader title={<span className="flex items-center gap-2"><StatusDot status={site.status} /> {site.name}</span>}
        subtitle={<a className="text-accent" href={`https://${site.domain.name}`} target="_blank" rel="noreferrer noopener">https://{site.domain.name}</a>}
        actions={site.coolifyAppUuid ? <ActionButton action={redeploySite} input={{ siteId: id }} variant="primary" success="Déploiement lancé." confirm="Redéployer ce site ?">Redéployer</ActionButton> : null} />
      {site.server.role !== "CLIENTS" && <div className="mb-4"><Alert>Site client hébergé sur « {site.server.name} », serveur non étiqueté « clients ».</Alert></div>}

      <div className="grid grid-cols-3 gap-4">
        <Card title="Site" className="col-span-1">
          <Dl items={[
            ["Client", <Link key="c" className="text-accent" href={`/clients/${site.client.id}`}>{site.client.legalName}</Link>],
            ["Serveur", <Link key="s" className="text-accent" href={`/servers/${site.server.id}`}>{site.server.name}</Link>],
            ["Dépôt", site.repoUrl ? `${site.repoUrl} (${site.branch})` : "-"],
            ["App Coolify", site.coolifyAppUuid ?? "non reliée"],
            ["Next.js", site.nextVersion ?? "inconnue"],
          ]} />
        </Card>
        <Card title="Temps de réponse (24 h)" className="col-span-2">
          {latency.length === 0 ? <Empty>Pas encore de mesure.</Empty> : <LatencyChart data={latency} />}
        </Card>
      </div>

      <Card title="Vérifications" className="mt-4">
        <table>
          <thead><tr><th></th><th>Vérification</th><th>Dernier résultat</th><th>Dernier passage</th><th></th></tr></thead>
          <tbody>
            {site.checks.map((c) => (
              <tr key={c.id} className={c.enabled ? "" : "opacity-50"}>
                <td><StatusDot status={c.status} /></td>
                <td>{CHECK_LABELS[c.type] ?? c.type}</td>
                <td className="max-w-lg">{c.lastMessage ?? "-"}</td>
                <td className="text-muted">{fmtAgo(c.lastRunAt)}</td>
                <td className="text-right"><ActionButton action={toggleCheck} input={{ checkId: c.id, enabled: !c.enabled }} variant="ghost">{c.enabled ? "Désactiver" : "Activer"}</ActionButton></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <Card title="Déploiements">
          {site.deployments.length === 0 ? <Empty>Aucun déploiement connu.</Empty> : (
            <table><thead><tr><th>Date</th><th>Statut</th><th>Durée</th><th>Commit</th></tr></thead><tbody>
              {site.deployments.map((d) => (
                <tr key={d.id}>
                  <td>{fmtDateTime(d.startedAt)}</td><td><Badge tone={DEP_TONE[d.status]}>{d.status}</Badge></td>
                  <td>{d.startedAt && d.finishedAt ? `${Math.round((d.finishedAt.getTime() - d.startedAt.getTime()) / 1000)} s` : "-"}</td>
                  <td className="font-mono text-xs">{d.commitSha?.slice(0, 7) ?? "-"}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          <p className="mt-2 text-xs text-muted">Logs détaillés : dans Coolify, application {site.coolifyAppUuid ?? "-"}.</p>
        </Card>
        <Card title="Variables d'environnement">{site.coolifyAppUuid ? <EnvVars siteId={id} /> : <Empty>Site non relié à Coolify.</Empty>}</Card>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <Card title="Surveillance">
          <ActionForm action={updateSiteMonitoring} extra={{ siteId: id }} success="Enregistré." className="grid grid-cols-2 gap-3">
            <Field label="Mot-clé attendu" name="keyword" defaultValue={site.keyword ?? ""} />
            <Field label="IPv4 attendue" name="expectedIpv4" defaultValue={site.expectedIpv4 ?? ""} />
            <Field label="IPv6 attendue" name="expectedIpv6" defaultValue={site.expectedIpv6 ?? ""} />
            <label className="flex items-center gap-2"><input type="checkbox" name="hasContactForm" defaultChecked={site.hasContactForm} /> Formulaire présent</label>
          </ActionForm>
        </Card>
        <Card title="Fenêtres de maintenance">
          {site.maintenance.map((w) => (
            <div key={w.id} className="mb-2 flex items-center justify-between">
              <span>{fmtDateTime(w.startsAt)} → {fmtDateTime(w.endsAt)} {w.reason && <span className="text-muted">({w.reason})</span>}</span>
              <ActionButton action={deleteMaintenanceWindow} input={{ id: w.id }} variant="ghost">Supprimer</ActionButton>
            </div>
          ))}
          <ActionForm action={saveMaintenanceWindow} extra={{ siteId: id }} submit="Planifier" className="grid grid-cols-3 items-end gap-2">
            <Field label="Début" name="startsAt" type="datetime-local" required />
            <Field label="Fin" name="endsAt" type="datetime-local" required />
            <Field label="Motif" name="reason" />
          </ActionForm>
        </Card>
      </div>

      <Card title="Incidents récents" className="mt-4">
        {site.incidents.length === 0 ? <Empty>Aucun incident.</Empty> : (
          <table><thead><tr><th>Incident</th><th>Début</th><th>Fin</th></tr></thead><tbody>
            {site.incidents.map((i) => (
              <tr key={i.id}><td><Badge tone={statusTone(i.severity === "CRITICAL" ? "CRIT" : "WARN")}>{i.severity === "CRITICAL" ? "Critique" : "Avert."}</Badge> {i.title}</td>
                <td>{fmtDateTime(i.startedAt)}</td><td>{i.resolvedAt ? fmtDateTime(i.resolvedAt) : <Badge tone="crit">en cours</Badge>}</td></tr>
            ))}
          </tbody></table>
        )}
      </Card>
    </>
  );
}
