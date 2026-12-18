import Link from "next/link";
import { headers } from "next/headers";
import { DEFAULT_THRESHOLDS, formatEuros, PROVIDER_LABELS, PROVIDERS, WRITE_CAPABLE, type Thresholds } from "@cockpit/core";
import { listCredentials, loadThresholds } from "@cockpit/db";
import { deleteAlertChannel, deleteMaintenanceWindow, saveAlertChannel, saveBrand, saveMaintenanceWindow, saveThresholds, setSpendLimit, testAlertChannel } from "@/actions/settings";
import { revokeSession } from "@/actions/security";
import { ActionButton, ActionForm } from "@/components/forms";
import { Badge, Card, Empty, Field, PageHeader, Select, fmtAgo, fmtDateTime } from "@/components/ui";
import { env } from "@/env";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";
import { getSetting } from "@/lib/settings";
import { CredentialForm, PasskeyManager, TestConnection } from "./settings-client";

export const metadata = { title: "Réglages" };
const TABS = [["providers", "Connexions"], ["alerts", "Alertes"], ["limits", "Plafond et identité"], ["thresholds", "Seuils"], ["maintenance", "Maintenance"], ["security", "Sécurité du compte"]] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const actor = await requirePageUser();
  const { tab = "providers" } = await searchParams;
  return (
    <>
      <PageHeader title="Réglages" />
      <nav aria-label="Onglets" className="mb-4 flex gap-1 border-b border-line">
        {TABS.map(([k, l]) => <Link key={k} href={`?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2 ${tab === k ? "border-accent" : "border-transparent text-muted hover:text-fg"}`}>{l}</Link>)}
      </nav>
      {tab === "providers" && <Providers />}
      {tab === "alerts" && <Alerts />}
      {tab === "limits" && <Limits />}
      {tab === "thresholds" && <ThresholdsTab />}
      {tab === "maintenance" && <Maintenance />}
      {tab === "security" && <Security currentSessionId={actor.sessionId} />}
    </>
  );
}

async function Providers() {
  const creds = await listCredentials(db);
  const rows = PROVIDERS.flatMap((p) => (WRITE_CAPABLE.includes(p) ? (["READ", "WRITE"] as const) : (["READ"] as const)).map((usage) => ({ provider: p, usage, cred: creds.find((c) => c.provider === p && c.usage === usage) })));
  return (
    <Card title="Connexions aux fournisseurs">
      <p className="mb-3 text-muted">Secrets chiffrés en base (AES-256-GCM, clé v{env.ENCRYPTION_KEY_VERSION}), jamais réaffichés. « Lecture » = utilisé par le worker (jeton lecture seule) ; « Écriture » = interface uniquement.</p>
      <table>
        <thead><tr><th>Fournisseur</th><th>Usage</th><th>État</th><th>Dernier test</th><th></th></tr></thead>
        <tbody>
          {rows.map(({ provider, usage, cred }) => (
            <tr key={`${provider}-${usage}`}>
              <td>{PROVIDER_LABELS[provider]}</td>
              <td>{usage === "READ" ? "Lecture / worker" : "Écriture / interface"}</td>
              <td>{cred ? <Badge tone="ok">{cred.label}</Badge> : <Badge>non configuré</Badge>}</td>
              <td>{cred?.lastTestedAt ? <>{cred.lastTestOk ? <Badge tone="ok">OK</Badge> : <Badge tone="crit">échec</Badge>} <span className="text-muted">{fmtAgo(cred.lastTestedAt)}</span></> : "-"}</td>
              <td className="flex justify-end gap-2">
                {cred && <TestConnection provider={provider} usage={usage} />}
                <CredentialForm provider={provider} usage={usage} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

async function Alerts() {
  const channels = await db.alertChannel.findMany({ include: { rules: true }, orderBy: { name: "asc" } });
  const mode = (c: (typeof channels)[number], s: string) => c.rules.find((r) => r.severity === s)?.mode ?? "OFF";
  return (
    <div className="grid grid-cols-2 gap-4">
      <Card title="Canaux">
        {channels.length === 0 ? <Empty>Aucun canal.</Empty> : (
          <table><thead><tr><th>Canal</th><th>Critique</th><th>Avertissement</th><th></th></tr></thead><tbody>
            {channels.map((c) => (
              <tr key={c.id}><td>{c.name} <Badge>{c.type}</Badge></td><td>{mode(c, "CRITICAL")}</td><td>{mode(c, "WARNING")}</td>
                <td className="flex justify-end gap-1"><ActionButton action={testAlertChannel} input={{ id: c.id }} variant="ghost" success="Envoyé.">Tester</ActionButton><ActionButton action={deleteAlertChannel} input={{ id: c.id }} variant="ghost" confirm="Supprimer ce canal ?">Supprimer</ActionButton></td></tr>
            ))}
          </tbody></table>
        )}
      </Card>
      <Card title="Ajouter un canal">
        <ActionForm action={saveAlertChannel} success="Canal enregistré." className="grid grid-cols-2 gap-3">
          <Field label="Nom" name="name" required />
          <Select label="Type" name="type"><option value="NTFY">Push ntfy</option><option value="TELEGRAM">Telegram</option><option value="EMAIL">Email</option><option value="WEBHOOK">Webhook signé (WhatsApp)</option></Select>
          <Field label="Destinataire (email)" name="to" type="email" />
          <div />
          <Select label="Incidents critiques" name="critical" defaultValue="IMMEDIATE"><option value="IMMEDIATE">Immédiat</option><option value="DIGEST">Digest 8h</option><option value="OFF">Aucun</option></Select>
          <Select label="Avertissements" name="warning" defaultValue="DIGEST"><option value="DIGEST">Digest 8h</option><option value="IMMEDIATE">Immédiat</option><option value="OFF">Aucun</option></Select>
        </ActionForm>
        <p className="mt-3 text-xs text-muted">Les secrets (jeton Telegram, clé HMAC du webhook, ntfy, Resend) se configurent dans « Connexions ».</p>
      </Card>
    </div>
  );
}

async function Limits() {
  const [limit, brand] = await Promise.all([getSetting("spendLimitCents"), getSetting("brand")]);
  return (
    <div className="grid grid-cols-2 gap-4">
      <Card title="Plafond de dépense mensuel (domaines)">
        <p className="mb-3">Actuel : <strong>{formatEuros(limit)}</strong> TTC / mois. Au-delà, tout achat est bloqué.</p>
        <ActionForm action={setSpendLimit} success="Plafond enregistré." className="flex items-end gap-3">
          <Field label="Nouveau plafond (€)" name="euros" type="number" min={0} max={5000} step="1" defaultValue={limit / 100} />
        </ActionForm>
      </Card>
      <Card title="Identité (rapports clients)">
        <ActionForm action={saveBrand} success="Enregistré." className="grid grid-cols-2 gap-3">
          <Field label="Nom" name="name" defaultValue={brand.name} required />
          <Field label="Email" name="email" type="email" defaultValue={brand.email} required />
          <Field label="Site web" name="website" defaultValue={brand.website} />
          <Field label="Téléphone" name="phone" defaultValue={brand.phone} />
        </ActionForm>
      </Card>
    </div>
  );
}

const THRESHOLD_FIELDS: [keyof Thresholds, string, string][] = [
  ["tlsWarnDays", "Certificat TLS : avertissement (jours restants)", "j"],
  ["tlsCritDays", "Certificat TLS : critique", "j"],
  ["domainWarnDays", "Domaine : avertissement (jours restants)", "j"],
  ["domainCritDays", "Domaine : critique", "j"],
  ["lighthouseWarn", "Lighthouse : avertissement sous", "/100"],
  ["lighthouseCrit", "Lighthouse : critique sous", "/100"],
  ["diskWarnPct", "Disque : avertissement au-delà de", "%"],
  ["diskCritPct", "Disque : critique au-delà de", "%"],
  ["ramWarnPct", "RAM : avertissement au-delà de", "%"],
  ["ramWindowMinutes", "RAM : durée soutenue", "min"],
  ["backupMaxHours", "Sauvegarde : âge maximal", "h"],
  ["confirmations", "Échecs consécutifs avant alerte (HTTP, mot-clé, DNS)", "essais"],
];

async function ThresholdsTab() {
  const t = await loadThresholds(db);
  return (
    <Card title="Seuils d'alerte">
      <p className="mb-3 text-muted">Appliqués dès le prochain check. Valeurs par défaut : tableau 2.6 du cahier des charges. Fuseau : Europe/Paris.</p>
      <ActionForm action={saveThresholds} success="Seuils enregistrés." className="grid grid-cols-2 gap-3">
        {THRESHOLD_FIELDS.map(([key, label, unit]) => (
          <Field key={key} label={label} name={key} type="number" required defaultValue={t[key]} hint={`${unit} (défaut : ${DEFAULT_THRESHOLDS[key]})`} />
        ))}
      </ActionForm>
    </Card>
  );
}

async function Maintenance() {
  const windows = await db.maintenanceWindow.findMany({ where: { endsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" }, include: { site: { select: { name: true } } } });
  return (
    <div className="grid grid-cols-2 gap-4">
      <Card title="Fenêtres à venir">
        {windows.length === 0 ? <Empty>Aucune.</Empty> : windows.map((w) => (
          <div key={w.id} className="mb-2 flex items-center justify-between">
            <span>{w.site?.name ?? "Tous les sites"} : {fmtDateTime(w.startsAt)} → {fmtDateTime(w.endsAt)}</span>
            <ActionButton action={deleteMaintenanceWindow} input={{ id: w.id }} variant="ghost">Supprimer</ActionButton>
          </div>
        ))}
      </Card>
      <Card title="Fenêtre globale (tous les sites)">
        <ActionForm action={saveMaintenanceWindow} submit="Planifier" className="grid grid-cols-2 gap-3">
          <Field label="Début (heure de Paris)" name="startsAt" type="datetime-local" required />
          <Field label="Fin" name="endsAt" type="datetime-local" required />
          <Field label="Motif" name="reason" />
        </ActionForm>
      </Card>
    </div>
  );
}

async function Security({ currentSessionId }: { currentSessionId: string }) {
  const h = await headers();
  const [sessions, passkeys] = await Promise.all([auth.api.listSessions({ headers: h }), auth.api.listPasskeys({ headers: h })]);
  return (
    <div className="grid grid-cols-2 gap-4">
      <Card title="Passkeys"><PasskeyManager passkeys={passkeys.map((p) => ({ id: p.id, name: p.name ?? "Sans nom", createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : null }))} /></Card>
      <Card title="Sessions actives">
        <table><tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td><div>{s.userAgent?.slice(0, 60) ?? "?"}</div><div className="text-xs text-muted">{s.ipAddress ?? "?"} · ouverte {fmtAgo(s.createdAt)}</div></td>
              <td className="text-right">{s.id === currentSessionId ? <Badge tone="accent">actuelle</Badge> : <ActionButton action={revokeSession} input={{ id: s.id }} variant="ghost">Révoquer</ActionButton>}</td>
            </tr>
          ))}
        </tbody></table>
      </Card>
    </div>
  );
}
