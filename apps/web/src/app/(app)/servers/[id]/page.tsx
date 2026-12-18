import Link from "next/link";
import { notFound } from "next/navigation";
import { formatEuros, idSchema } from "@cockpit/core";
import { rebootServer, updateServer } from "@/actions/servers";
import { ActionForm, DangerConfirm } from "@/components/forms";
import { Alert, Badge, Card, Dl, Empty, Field, PageHeader, Select, StatusDot, fmtAgo, fmtDateTime } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  const s = await db.server.findUnique({
    where: { id },
    include: {
      sites: { select: { id: true, name: true, status: true, client: { select: { legalName: true } } } },
      metrics: { orderBy: { measuredAt: "desc" }, take: 1 },
      incidents: { orderBy: { startedAt: "desc" }, take: 20 },
    },
  });
  if (!s) notFound();
  const m = s.metrics[0];
  return (
    <>
      <PageHeader title={s.name} subtitle={`${s.serverType} à ${s.location}, synchronisé ${fmtAgo(s.lastSyncAt)}`} actions={
        <DangerConfirm action={rebootServer} input={{ id }} expected={s.name} label="Redémarrer"
          description={<p>Redémarrage doux du serveur. Tous les sites hébergés ({s.sites.length}) seront indisponibles quelques minutes.</p>} />
      } />
      {s.role !== "CLIENTS" && s.sites.length > 0 && <div className="mb-4"><Alert>Ce serveur héberge des sites clients mais n&apos;est pas étiqueté « clients ».</Alert></div>}
      {!s.metricsUrl && <div className="mb-4"><Alert tone="muted">RAM et disque indisponibles : Hetzner ne les fournit pas. Renseigne l&apos;URL node_exporter (tailnet) ci-dessous.</Alert></div>}
      <div className="grid grid-cols-2 gap-4">
        <Card title="Serveur">
          <Dl items={[
            ["État", s.status], ["IPv4", s.ipv4], ["IPv6", s.ipv6], ["Coût mensuel", formatEuros(s.monthlyCostCents)],
            ["CPU / RAM / disque", m ? `${m.cpuPct?.toFixed(0) ?? "-"} % / ${m.ramPct?.toFixed(0) ?? "-"} % / ${m.diskPct?.toFixed(0) ?? "-"} %` : "-"],
            ["Sauvegardes", s.backupsEnabled ? `activées, dernière ${fmtAgo(s.lastBackupAt)}` : <Badge key="b" tone="warn">désactivées</Badge>],
            ["Dernier snapshot", fmtAgo(s.lastSnapshotAt)], ["Coolify", s.coolifyServerUuid ?? "non relié"],
          ]} />
        </Card>
        <Card title="Étiquette et métriques">
          <ActionForm action={updateServer} extra={{ id }} success="Enregistré." className="flex flex-col gap-3">
            <Select label="Étiquette" name="role" defaultValue={s.role ?? ""}>
              <option value="">Non étiqueté</option><option value="CLIENTS">clients</option><option value="PERSO">perso</option><option value="COCKPIT">cockpit</option>
            </Select>
            <Field label="URL node_exporter (tailnet)" name="metricsUrl" defaultValue={s.metricsUrl ?? ""} placeholder="http://100.101.1.2:9100/metrics" />
          </ActionForm>
        </Card>
        <Card title="Sites hébergés">
          {s.sites.length === 0 ? <Empty>Aucun.</Empty> : s.sites.map((x) => <div key={x.id} className="flex items-center gap-2 py-1"><StatusDot status={x.status} /><Link className="text-accent" href={`/sites/${x.id}`}>{x.name}</Link><span className="text-muted">{x.client.legalName}</span></div>)}
        </Card>
        <Card title="Incidents">
          {s.incidents.length === 0 ? <Empty>Aucun.</Empty> : s.incidents.map((i) => <div key={i.id} className="py-1">{fmtDateTime(i.startedAt)}, {i.title} {i.resolvedAt ? "" : <Badge tone="crit">en cours</Badge>}</div>)}
        </Card>
      </div>
    </>
  );
}
