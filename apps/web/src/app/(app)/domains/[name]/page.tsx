import Link from "next/link";
import { notFound } from "next/navigation";
import { daysUntil, domainNameSchema } from "@cockpit/core";
import { linkDomainToClient, setAutoRenew, setDnssec, setTransferLock } from "@/actions/domains";
import { ActionButton } from "@/components/forms";
import { Alert, Badge, Card, Dl, PageHeader, fmtAgo, fmtDate } from "@/components/ui";
import { db } from "@/lib/db";
import { getDomain, ownerMatches } from "@/lib/dal/domains";
import { requirePageUser } from "@/lib/dal/session";
import { AuthCode, DnsEditor, LinkClient } from "./domain-client";

export default async function DomainPage({ params }: { params: Promise<{ name: string }> }) {
  await requirePageUser();
  const parsed = domainNameSchema.safeParse(decodeURIComponent((await params).name));
  if (!parsed.success) notFound();
  const d = await getDomain(parsed.data);
  if (!d) notFound();
  const [servers, clients] = await Promise.all([
    db.server.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, role: true, ipv4: true } }),
    db.client.findMany({ orderBy: { legalName: "asc" }, select: { id: true, legalName: true } }),
  ]);
  const owner = ownerMatches(d);
  const days = d.expiresAt ? daysUntil(d.expiresAt) : null;
  const isOvh = d.registrar === "OVH";

  return (
    <>
      <PageHeader title={d.name} subtitle={`Synchro ${fmtAgo(d.lastSyncAt)}`} />
      <div className="mb-4 flex flex-col gap-2">
        {!d.autoRenew && <Alert tone="crit">Renouvellement automatique DÉSACTIVÉ : le domaine du client peut expirer.</Alert>}
        {owner === false && <Alert tone="crit">Le titulaire n&apos;est pas le client. Le client doit toujours être titulaire de son domaine.</Alert>}
        {!d.client && <Alert>Domaine non rattaché à un client.</Alert>}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Card title="Domaine">
          <Dl items={[
            ["Client", d.client ? <Link key="c" className="text-accent" href={`/clients/${d.client.id}`}>{d.client.legalName}</Link> : "-"],
            ["Registrar", d.registrar],
            ["Expiration", `${fmtDate(d.expiresAt)}${days !== null ? ` (${days} j)` : ""}`],
            ["Renouvellement auto", d.autoRenew ? <Badge key="a" tone="ok">activé</Badge> : <Badge key="a" tone="crit">désactivé</Badge>],
            ["DNSSEC", d.dnssec ? "activé" : "désactivé"],
            ["Verrou de transfert", d.transferLock ? "posé" : "levé"],
            ["Sites", d.sites.map((s) => s.name).join(", ") || "-"],
          ]} />
          {isOvh && (
            <div className="mt-4 flex flex-wrap gap-2">
              <ActionButton action={setAutoRenew} input={{ domain: d.name, enabled: !d.autoRenew }} variant={d.autoRenew ? "secondary" : "primary"} confirm={d.autoRenew ? "Désactiver le renouvellement automatique ?" : undefined}>
                {d.autoRenew ? "Désactiver le renouvellement" : "Activer le renouvellement"}
              </ActionButton>
              <ActionButton action={setDnssec} input={{ domain: d.name, enabled: !d.dnssec }}>{d.dnssec ? "Désactiver DNSSEC" : "Activer DNSSEC"}</ActionButton>
              <ActionButton action={setTransferLock} input={{ domain: d.name, enabled: !d.transferLock }} confirm={d.transferLock ? "Lever le verrou de transfert ?" : undefined}>{d.transferLock ? "Lever le verrou" : "Poser le verrou"}</ActionButton>
            </div>
          )}
        </Card>
        <Card title="Client et transfert">
          <LinkClient action={linkDomainToClient} domain={d.name} clients={clients} current={d.client?.id ?? null} />
          {isOvh && <div className="mt-4"><AuthCode domain={d.name} /></div>}
        </Card>
      </div>
      {isOvh ? (
        <div className="mt-4">
          <DnsEditor domain={d.name} servers={servers} defaultMail={d.client?.emailProvider ?? "NONE"}
            records={d.records.map((r) => ({ id: String(r.externalId), subdomain: r.subdomain, type: r.type, target: r.target, ttl: r.ttl }))} />
        </div>
      ) : <div className="mt-4"><Alert tone="muted">Zone DNS gérée hors OVH : édition non disponible (expiration suivie via RDAP).</Alert></div>}
    </>
  );
}
