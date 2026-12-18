import Link from "next/link";
import { Badge, ButtonLink, Card, Empty, PageHeader, fmtDateTime } from "@/components/ui";
import { auditFilterSchema, searchAudit } from "@/lib/dal/audit";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Journal d'audit" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requirePageUser();
  const raw = await searchParams;
  const parsed = auditFilterSchema.safeParse(raw);
  const f = parsed.success ? parsed.data : auditFilterSchema.parse({});
  const { rows, total, pages } = await searchAudit(f);
  const qs = (extra: Record<string, string | number>) => new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])), ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) }).toString();
  return (
    <>
      <PageHeader title="Journal d'audit" subtitle={`${total} entrée(s). Ajout seul : rien ne peut être modifié ni effacé.`} actions={<ButtonLink href={`/api/audit/export?${qs({})}`}>Exporter en CSV</ButtonLink>} />
      <Card>
        <form className="mb-3 flex flex-wrap items-end gap-2">
          <input name="action" defaultValue={f.action} placeholder="Action (préfixe, ex. domain.)" aria-label="Action" className="rounded-md border border-line bg-bg px-2.5 py-1.5" />
          <select name="result" defaultValue={f.result ?? ""} aria-label="Résultat" className="rounded-md border border-line bg-bg px-2.5 py-1.5"><option value="">Tous résultats</option><option>SUCCESS</option><option>FAILURE</option><option>DENIED</option></select>
          <input type="date" name="from" defaultValue={f.from} aria-label="Du" className="rounded-md border border-line bg-bg px-2.5 py-1.5" />
          <input type="date" name="to" defaultValue={f.to} aria-label="Au" className="rounded-md border border-line bg-bg px-2.5 py-1.5" />
          <button className="rounded-md border border-line px-3 py-1.5">Filtrer</button>
        </form>
        {rows.length === 0 ? <Empty>Aucune entrée.</Empty> : (
          <table>
            <thead><tr><th>Date</th><th>Action</th><th>Cible</th><th>Résultat</th><th>IP</th><th>Détails</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={String(r.id)}>
                  <td className="whitespace-nowrap">{fmtDateTime(r.at)}</td>
                  <td className="font-mono text-xs">{r.action}</td>
                  <td className="text-xs">{r.targetType} {r.targetId?.slice(0, 12)}</td>
                  <td><Badge tone={r.result === "SUCCESS" ? "ok" : r.result === "DENIED" ? "warn" : "crit"}>{r.result}</Badge></td>
                  <td className="font-mono text-xs">{r.ip ?? "-"}</td>
                  <td>{(r.before || r.after) && <details><summary className="cursor-pointer text-muted">avant / après</summary><pre className="max-w-xl overflow-auto text-xs">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre></details>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-3 flex gap-3">
          {f.page > 1 && <Link className="text-accent" href={`?${qs({ page: f.page - 1 })}`}>← Précédent</Link>}
          <span className="text-muted">Page {f.page} / {pages}</span>
          {f.page < pages && <Link className="text-accent" href={`?${qs({ page: f.page + 1 })}`}>Suivant →</Link>}
        </div>
      </Card>
    </>
  );
}
