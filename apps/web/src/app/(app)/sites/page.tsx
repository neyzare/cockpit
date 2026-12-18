import Link from "next/link";
import { requestSync } from "@/actions/domains";
import { ActionButton } from "@/components/forms";
import { Badge, ButtonLink, Card, Empty, PageHeader, StatusDot } from "@/components/ui";
import { listSites } from "@/lib/dal/sites";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Sites" };

export default async function SitesPage() {
  await requirePageUser();
  const sites = await listSites();
  return (
    <>
      <PageHeader title="Sites" subtitle={`${sites.length} site(s)`} actions={<>
        <ActionButton action={requestSync} input={{ job: "sync/coolify-apps" }} success="Synchro demandée.">Synchroniser Coolify</ActionButton>
        <ButtonLink href="/sites/new" variant="primary">Nouveau site</ButtonLink>
      </>} />
      <Card>
        {sites.length === 0 ? <Empty>Aucun site.</Empty> : (
          <table>
            <thead><tr><th></th><th>Site</th><th>Client</th><th>Domaine</th><th>Serveur</th><th>Next.js</th><th>Checks en alerte</th></tr></thead>
            <tbody>
              {sites.map((s) => {
                const bad = s.checks.filter((c) => c.status === "WARN" || c.status === "CRIT");
                return (
                  <tr key={s.id}>
                    <td><StatusDot status={s.status} /></td>
                    <td><Link className="text-accent hover:underline" href={`/sites/${s.id}`}>{s.name}</Link></td>
                    <td><Link href={`/clients/${s.client.id}`}>{s.client.legalName}</Link></td>
                    <td>{s.domain.name}</td>
                    <td>{s.server.name} {s.server.role !== "CLIENTS" && <Badge tone="warn">non « clients »</Badge>}</td>
                    <td className="font-mono text-xs">{s.nextVersion ?? "-"}</td>
                    <td className="flex flex-wrap gap-1">{bad.length === 0 ? <span className="text-muted">-</span> : bad.map((c) => <Badge key={c.type} tone={c.status === "CRIT" ? "crit" : "warn"}>{c.type}</Badge>)}</td>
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
