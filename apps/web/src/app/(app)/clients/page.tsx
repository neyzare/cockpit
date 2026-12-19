import Link from "next/link";
import { formatEuros } from "@cockpit/core";
import { Badge, ButtonLink, Card, Empty, PageHeader } from "@/components/ui";
import { clientMargins, listClients } from "@/lib/dal/clients";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Clients" };
const STATUS: Record<string, [string, "ok" | "warn" | "muted" | "crit"]> = {
  PERSONAL: ["Personnel", "ok"], PROSPECT: ["Prospect", "muted"], ACTIVE: ["Actif", "ok"], SUSPENDED: ["Suspendu", "warn"], TERMINATED: ["Résilié", "crit"],
};

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requirePageUser();
  const { q } = await searchParams;
  const clients = await listClients(q);
  const margins = await clientMargins(clients.map((c) => c.id));
  return (
    <>
      <PageHeader title="Clients" subtitle={`${clients.length} client(s)`} actions={<ButtonLink href="/clients/new" variant="primary">Nouveau client</ButtonLink>} />
      <Card>
        <form className="mb-3"><input name="q" defaultValue={q} placeholder="Filtrer (nom, ville)…" aria-label="Filtrer les clients" className="w-64 rounded-md border border-line bg-bg px-2.5 py-1.5" /></form>
        {clients.length === 0 ? <Empty>Aucun client.</Empty> : (
          <table>
            <thead><tr><th>Client</th><th>Statut</th><th>Formule</th><th className="text-right">Revenu / mois</th><th className="text-right">Coût / mois</th><th className="text-right">Marge</th><th>Sites</th><th>Domaines</th></tr></thead>
            <tbody>
              {clients.map((c) => {
                const m = margins.get(c.id);
                const [label, tone] = STATUS[c.status] ?? ["?", "muted"];
                return (
                  <tr key={c.id}>
                    <td><Link className="text-accent hover:underline" href={`/clients/${c.id}`}>{c.legalName}</Link><div className="text-xs text-muted">{c.city}</div></td>
                    <td><Badge tone={tone}>{label}</Badge></td>
                    <td>{c.subscription?.plan ?? "-"}</td>
                    <td className="text-right tabular-nums">{m ? formatEuros(m.revenue) : "-"}</td>
                    <td className="text-right tabular-nums">{m ? formatEuros(m.cost) : "-"}</td>
                    <td className={`text-right tabular-nums ${m && m.margin < 0 ? "text-crit" : ""}`}>{m ? formatEuros(m.margin) : "-"}</td>
                    <td>{c._count.sites}</td>
                    <td>{c._count.domains}</td>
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
