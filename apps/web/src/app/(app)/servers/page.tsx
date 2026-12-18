import Link from "next/link";
import { backupStatus } from "@cockpit/core";
import { loadThresholds } from "@cockpit/db";
import { requestSync } from "@/actions/domains";
import { ActionButton } from "@/components/forms";
import { Badge, Card, Empty, PageHeader, StatusDot, fmtAgo } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Serveurs" };
const ROLE = { CLIENTS: ["clients", "ok"], PERSO: ["perso", "accent"], COCKPIT: ["cockpit", "accent"] } as const;

export default async function ServersPage() {
  await requirePageUser();
  const t = await loadThresholds(db);
  const servers = await db.server.findMany({
    orderBy: { name: "asc" },
    include: { metrics: { orderBy: { measuredAt: "desc" }, take: 1 }, _count: { select: { sites: true } }, incidents: { where: { resolvedAt: null }, select: { id: true } } },
  });
  return (
    <>
      <PageHeader title="Serveurs" actions={<ActionButton action={requestSync} input={{ job: "sync/hetzner-servers" }} success="Synchro demandée.">Synchroniser Hetzner</ActionButton>} />
      <Card>
        {servers.length === 0 ? <Empty>Aucun serveur synchronisé.</Empty> : (
          <table>
            <thead><tr><th></th><th>Serveur</th><th>Étiquette</th><th>Type / lieu</th><th>IP</th><th>CPU</th><th>RAM</th><th>Disque</th><th>Sauvegarde</th><th>Sites</th></tr></thead>
            <tbody>
              {servers.map((s) => {
                const m = s.metrics[0];
                const role = s.role ? ROLE[s.role] : null;
                return (
                  <tr key={s.id}>
                    <td><StatusDot status={s.incidents.length ? "CRIT" : s.status === "running" ? "OK" : "WARN"} /></td>
                    <td><Link className="text-accent hover:underline" href={`/servers/${s.id}`}>{s.name}</Link><div className="text-xs text-muted">{s.status}</div></td>
                    <td>{role ? <Badge tone={role[1]}>{role[0]}</Badge> : <Badge tone="warn">non étiqueté</Badge>}</td>
                    <td>{s.serverType} · {s.location}</td>
                    <td className="font-mono text-xs">{s.ipv4}</td>
                    <td className="tabular-nums">{m?.cpuPct != null ? `${Math.round(m.cpuPct)} %` : "-"}</td>
                    <td className="tabular-nums">{m?.ramPct != null ? `${Math.round(m.ramPct)} %` : "-"}</td>
                    <td className={`tabular-nums ${m?.diskPct != null && m.diskPct > t.diskWarnPct ? "text-warn" : ""}`}>{m?.diskPct != null ? `${Math.round(m.diskPct)} %` : "-"}</td>
                    <td><Badge tone={backupStatus(s.lastBackupAt, new Date(), t) === "OK" ? "ok" : "warn"}>{fmtAgo(s.lastBackupAt)}</Badge></td>
                    <td>{s._count.sites}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
