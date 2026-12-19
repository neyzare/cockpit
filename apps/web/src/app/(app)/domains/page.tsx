import Link from "next/link";
import { daysUntil, domainExpiryStatus } from "@cockpit/core";
import { loadThresholds } from "@cockpit/db";
import { addExternalDomain, requestSync } from "@/actions/domains";
import { ActionButton, ActionForm } from "@/components/forms";
import { Badge, ButtonLink, Card, Empty, Field, PageHeader, StatusDot, fmtAgo, fmtDate } from "@/components/ui";
import { db } from "@/lib/db";
import { listDomains, ownerMatches } from "@/lib/dal/domains";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Domaines" };

export default async function DomainsPage() {
  await requirePageUser();
  const thresholds = await loadThresholds(db);
  const domains = await listDomains();
  const lastSync = domains.reduce<Date | null>((m, d) => (d.lastSyncAt && (!m || d.lastSyncAt > m) ? d.lastSyncAt : m), null);
  return (
    <>
      <PageHeader title="Domaines" subtitle={`Dernière synchro OVH : ${fmtAgo(lastSync)}`} actions={<>
        <ActionButton action={requestSync} input={{ job: "sync/ovh-domains" }} success="Synchro demandée.">Synchroniser</ActionButton>
        <ButtonLink href="/domains/orders">Commandes</ButtonLink>
        <ButtonLink href="/domains/search" variant="primary">Rechercher / acheter</ButtonLink>
      </>} />
      <Card title="Ajouter un domaine d'un autre registrar (IONOS...)" className="mb-4">
        <ActionForm action={addExternalDomain} submit="Ajouter" success="Domaine ajouté." className="flex items-end gap-3">
          <Field label="Nom de domaine" name="domain" placeholder="exemple.fr" required />
        </ActionForm>
      </Card>
      <Card>
        {domains.length === 0 ? <Empty>Aucun domaine. Ajoute-en un ci-dessus, ou configure OVH dans les réglages puis lance une synchro.</Empty> : (
          <table>
            <thead><tr><th></th><th>Domaine</th><th>Client</th><th>Titulaire</th><th>Expiration</th><th>Renouv. auto</th><th>DNSSEC</th><th>Verrou</th><th>Registrar</th></tr></thead>
            <tbody>
              {domains.map((d) => {
                const days = d.expiresAt ? daysUntil(d.expiresAt) : null;
                const owner = ownerMatches(d);
                return (
                  <tr key={d.id}>
                    <td><StatusDot status={domainExpiryStatus(days, d.autoRenew, thresholds)} /></td>
                    <td><Link className="text-accent hover:underline" href={`/domains/${d.name}`}>{d.name}</Link></td>
                    <td>{d.client ? <Link href={`/clients/${d.client.id}`}>{d.client.legalName}</Link> : <Badge tone="warn">non rattaché</Badge>}</td>
                    <td>{owner === null ? <Badge>à vérifier</Badge> : owner ? <Badge tone="ok">client</Badge> : <Badge tone="crit">≠ client</Badge>}</td>
                    <td className="tabular-nums">{fmtDate(d.expiresAt)}{days !== null && <span className="text-muted"> ({days} j)</span>}</td>
                    <td>{d.autoRenew ? <Badge tone="ok">oui</Badge> : <Badge tone="crit">NON</Badge>}</td>
                    <td>{d.dnssec ? "oui" : "non"}</td>
                    <td>{d.transferLock ? "oui" : <Badge tone="warn">non</Badge>}</td>
                    <td>{d.registrar}</td>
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
