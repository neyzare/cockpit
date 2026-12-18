"use client";
import { useState } from "react";
import { formatEuros } from "@cockpit/core/money";
import { confirmDomainOrder, prepareDomainOrder, searchDomain } from "@/actions/domains";
import { DangerConfirm } from "@/components/forms";
import { ActionMessage, useAction } from "@/components/use-action";
import { Alert, Badge, Button, Dl, Field, Select } from "@/components/ui";

type Clients = { id: string; legalName: string; siren: string | null }[];

export function DomainPurchase({ clients, defaultClientId }: { clients: Clients; defaultClientId?: string }) {
  const s = useAction(searchDomain, { refresh: false });
  const p = useAction(prepareDomainOrder, { refresh: false });
  const [clientId, setClientId] = useState(defaultClientId ?? clients[0]?.id ?? "");
  const [years, setYears] = useState(1);
  const [done, setDone] = useState<string | null>(null);
  const found = s.result?.ok ? s.result.data : null;
  const order = p.result?.ok ? p.result.data : null;

  return (
    <div className="flex flex-col gap-5">
      <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); p.reset(); setDone(null); void s.run({ domain: String(new FormData(e.currentTarget).get("domain")) }); }}>
        <div className="w-80"><Field label="Nom de domaine" name="domain" placeholder="chez-paul.fr" required /></div>
        <Button type="submit" variant="primary" disabled={s.pending}>{s.pending ? "…" : "Vérifier"}</Button>
      </form>
      <ActionMessage result={s.result} />

      {found && (
        <div className="rounded-md border border-line p-4">
          <div className="mb-3 flex items-center gap-2"><strong className="text-base">{found.domain}</strong>{found.available ? <Badge tone="ok">disponible</Badge> : <Badge tone="crit">indisponible</Badge>}{found.premium && <Badge tone="warn">premium</Badge>}</div>
          {found.available && (
            <>
              <Dl items={[
                ["Création (1re année)", found.createPriceCents === null ? "-" : formatEuros(found.createPriceCents)],
                ["Renouvellement annuel", found.renewPriceCents === null ? "inconnu" : formatEuros(found.renewPriceCents)],
                ["Coût réel sur 3 ans", found.threeYearCents === null ? "-" : <strong key="3y">{formatEuros(found.threeYearCents)}</strong>],
              ]} />
              <div className="mt-4 flex items-end gap-3">
                <Select label="Titulaire (le client)" name="clientId" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.legalName}{c.siren ? "" : " (SIREN manquant)"}</option>)}
                </Select>
                <Select label="Durée" name="years" value={years} onChange={(e) => setYears(Number(e.target.value))}>
                  {[1, 2, 3].map((y) => <option key={y} value={y}>{y} an{y > 1 ? "s" : ""}</option>)}
                </Select>
                <Button disabled={p.pending || !clientId} onClick={() => void p.run({ domain: found.domain, clientId, durationYears: years })}>{p.pending ? "…" : "Préparer la commande"}</Button>
              </div>
              <ActionMessage result={p.result} />
            </>
          )}
        </div>
      )}

      {order && !done && (
        <div className="rounded-md border border-warn/40 bg-warn/5 p-4">
          <h2 className="mb-2 font-semibold">Récapitulatif avant paiement</h2>
          <Dl items={[
            ["Domaine", order.domainName], ["Titulaire", order.owner], ["Durée", `${order.durationYears} an(s)`],
            ["Montant TTC débité", <strong key="p">{formatEuros(order.priceCents)}</strong>], ["Renouvellement annuel", formatEuros(order.renewPriceCents)],
            ["Coût sur 3 ans", formatEuros(order.threeYearCents)], ["Budget restant ce mois", formatEuros(order.remainingBudgetCents)],
            ["Renouvellement automatique", "activé"],
          ]} />
          {order.dryRun && <div className="mt-3"><Alert>Mode dry-run : aucune commande ne sera passée chez OVH.</Alert></div>}
          <div className="mt-4">
            <DangerConfirm action={confirmDomainOrder} input={{ orderId: order.id, idempotencyKey: order.idempotencyKey }} expected={order.domainName}
              label={`Acheter ${order.domainName} pour ${formatEuros(order.priceCents)}`}
              description={<p>Le paiement utilise le moyen de paiement par défaut du compte OVH. Ta passkey sera demandée. Un double clic ne crée jamais deux commandes.</p>}
              onSuccess={(r) => setDone(r.duplicate ? `Commande déjà soumise (OVH ${r.ovhOrderId ?? "?"}).` : `Commande passée (OVH ${r.ovhOrderId}). Le domaine apparaîtra après la prochaine synchro.`)} />
          </div>
        </div>
      )}
      {done && <Alert tone="ok">{done}</Alert>}
    </div>
  );
}

