import { formatEuros } from "@cockpit/core";
import { Badge, Card, Empty, PageHeader, fmtDateTime } from "@/components/ui";
import { listOrders } from "@/lib/dal/domains";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Commandes de domaines" };
const tone = { DRAFT: "muted", SUBMITTED: "accent", PAID: "ok", FAILED: "crit", CANCELLED: "muted" } as const;

export default async function OrdersPage() {
  await requirePageUser();
  const orders = await listOrders();
  return (
    <>
      <PageHeader title="Commandes de domaines" />
      <Card>
        {orders.length === 0 ? <Empty>Aucune commande.</Empty> : (
          <table>
            <thead><tr><th>Date</th><th>Domaine</th><th>Titulaire</th><th className="text-right">Montant TTC</th><th>Statut</th><th>Commande OVH</th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>{fmtDateTime(o.createdAt)}</td><td>{o.domainName}</td><td>{o.client.legalName}</td>
                  <td className="text-right tabular-nums">{formatEuros(o.priceCents)}</td>
                  <td><Badge tone={tone[o.status]}>{o.status}</Badge> {o.dryRun && <Badge tone="warn">dry-run</Badge>}{o.error && <div className="text-xs text-crit">{o.error} (vérifier dans l&apos;espace client OVH)</div>}</td>
                  <td className="font-mono text-xs">{o.ovhOrderId ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
