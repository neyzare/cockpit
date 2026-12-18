import Link from "next/link";
import { acknowledgeIncident } from "@/actions/incidents";
import { ActionButton } from "@/components/forms";
import { Badge, Card, Empty, PageHeader, fmtDateTime } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Incidents" };
const duration = (a: Date, b: Date | null) => { const m = Math.round(((b ?? new Date()).getTime() - a.getTime()) / 60_000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requirePageUser();
  const resolved = (await searchParams).show === "resolved";
  const incidents = await db.incident.findMany({
    where: { resolvedAt: resolved ? { not: null } : null },
    orderBy: { startedAt: "desc" },
    take: 200,
    include: { site: { select: { id: true, name: true } }, server: { select: { id: true, name: true } } },
  });
  return (
    <>
      <PageHeader title="Incidents" actions={<Link className="text-accent" href={resolved ? "/incidents" : "?show=resolved"}>{resolved ? "Voir les incidents en cours" : "Voir les incidents résolus"}</Link>} />
      <Card>
        {incidents.length === 0 ? <Empty>{resolved ? "Aucun incident résolu." : "Aucun incident en cours."}</Empty> : (
          <table>
            <thead><tr><th>Sévérité</th><th>Incident</th><th>Cible</th><th>Début</th><th>Durée</th><th></th></tr></thead>
            <tbody>
              {incidents.map((i) => (
                <tr key={i.id}>
                  <td><Badge tone={i.severity === "CRITICAL" ? "crit" : "warn"}>{i.severity === "CRITICAL" ? "Critique" : "Avertissement"}</Badge></td>
                  <td>{i.title}</td>
                  <td>{i.site ? <Link className="text-accent" href={`/sites/${i.site.id}`}>{i.site.name}</Link> : i.server ? <Link className="text-accent" href={`/servers/${i.server.id}`}>{i.server.name}</Link> : "-"}</td>
                  <td>{fmtDateTime(i.startedAt)}</td>
                  <td>{duration(i.startedAt, i.resolvedAt)}</td>
                  <td className="text-right">{!i.resolvedAt && (i.acknowledgedAt ? <Badge>acquitté</Badge> : <ActionButton action={acknowledgeIncident} input={{ id: i.id }} variant="ghost">Acquitter</ActionButton>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
