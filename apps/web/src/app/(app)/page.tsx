import Link from "next/link";
import { formatEuros } from "@cockpit/core";
import { DailyLineChart, UptimeChart } from "@/components/charts";
import { Alert, Badge, Card, Empty, PageHeader, StatusDot, fmtAgo, fmtDateTime } from "@/components/ui";
import { dashboardData } from "@/lib/dal/dashboard";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Tableau de bord" };
const dayTone = (d: number | null, warn: number, crit: number) => (d === null ? "muted" : d < crit ? "crit" : d < warn ? "warn" : "muted");

export default async function Dashboard() {
  await requirePageUser();
  const d = await dashboardData();
  const stale = d.syncs.filter((s) => !s.ok || !s.at || Date.now() - new Date(s.at).getTime() > 2 * 3600_000);

  return (
    <>
      <PageHeader title="Tableau de bord" subtitle={`${d.cards.length} site(s) · ${d.openIncidents.length} incident(s) en cours`} />

      {stale.map((s) => (
        <div key={s.key} className="mb-2"><Alert tone="muted">Fournisseur {s.key} : données en cache, dernière synchro réussie {s.at ? fmtAgo(s.at) : "jamais"}{s.error ? ` (${s.error})` : ""}.</Alert></div>
      ))}

      {d.openIncidents.length > 0 && (
        <section aria-label="Incidents en cours" className="mb-4 rounded-lg border border-crit/40 bg-crit/10 p-3">
          <h2 className="mb-2 font-semibold text-crit">Incidents en cours</h2>
          <ul className="flex flex-col gap-1">
            {d.openIncidents.map((i) => (
              <li key={i.id} className="flex gap-2">
                <Badge tone={i.severity === "CRITICAL" ? "crit" : "warn"}>{i.severity === "CRITICAL" ? "Critique" : "Avert."}</Badge>
                <Link className="hover:underline" href={i.site ? `/sites/${i.site.id}` : i.server ? `/servers/${i.server.id}` : "/incidents"}>{i.title}</Link>
                <span className="text-muted">depuis {fmtAgo(i.startedAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-4 grid grid-cols-4 gap-4">
        <Card title="Revenu récurrent"><p className="text-2xl tabular-nums">{formatEuros(d.totals.revenue)}<span className="text-sm text-muted"> / mois</span></p></Card>
        <Card title="Coût réel"><p className="text-2xl tabular-nums">{formatEuros(d.totals.cost)}<span className="text-sm text-muted"> / mois</span></p></Card>
        <Card title="Marge"><p className={`text-2xl tabular-nums ${d.totals.margin < 0 ? "text-crit" : "text-ok"}`}>{formatEuros(d.totals.margin)}</p></Card>
        <Card title="Échéances à 30 jours">
          {d.deadlines.length === 0 ? <p className="text-muted">Rien à signaler.</p> : (
            <ul className="flex flex-col gap-1">{d.deadlines.slice(0, 6).map((x) => <li key={x.label} className="flex justify-between gap-2"><span className={x.critical ? "text-crit" : ""}>{x.label}</span><Badge tone={x.critical ? "crit" : "warn"}>{x.days === null ? "?" : `${x.days} j`}</Badge></li>)}</ul>
          )}
        </Card>
      </div>

      <section aria-label="Sites" className="mb-4 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {d.cards.length === 0 && <Card><Empty>Aucun site. <Link className="text-accent" href="/sites/new">Créer un site</Link></Empty></Card>}
        {d.cards.map((c) => (
          <Link key={c.id} href={`/sites/${c.id}`} className="rounded-lg border border-line bg-panel p-3 hover:border-accent">
            <div className="flex items-center gap-2"><StatusDot status={c.status} /><strong className="truncate">{c.name}</strong></div>
            <div className="mb-2 truncate text-xs text-muted">{c.domain} · {c.client}</div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <Badge tone="muted">{c.latency !== null ? `${c.latency} ms` : "- ms"}</Badge>
              <Badge tone={dayTone(c.domainDays, d.thresholds.domainWarnDays, d.thresholds.domainCritDays)}>domaine {c.domainDays ?? "?"} j</Badge>
              <Badge tone={dayTone(c.certDays, d.thresholds.tlsWarnDays, d.thresholds.tlsCritDays)}>TLS {c.certDays ?? "?"} j</Badge>
              {c.lighthouse !== null && <Badge tone={c.lighthouse < d.thresholds.lighthouseCrit ? "crit" : c.lighthouse < d.thresholds.lighthouseWarn ? "warn" : "ok"}>LH {c.lighthouse}</Badge>}
              {c.wrongServer && <Badge tone="warn">serveur non « clients »</Badge>}
            </div>
            <div className="mt-2 truncate text-xs text-muted">{c.lastIncident ? `Dernier incident : ${c.lastIncident.title} (${fmtDateTime(c.lastIncident.startedAt)})` : "Aucun incident"}</div>
          </Link>
        ))}
      </section>

      <div className="grid grid-cols-3 gap-4">
        <Card title="Disponibilité (30 jours)">{d.uptime.length ? <UptimeChart data={d.uptime} /> : <Empty>Pas encore d&apos;agrégat journalier.</Empty>}</Card>
        <Card title="Temps de réponse moyen (30 jours)">{d.latency.length ? <DailyLineChart data={d.latency} unit=" ms" label="Temps de réponse" /> : <Empty>Pas encore de données.</Empty>}</Card>
        <Card title="Lighthouse (mobile)">
          {d.lighthouse.length === 0 ? <Empty>Pas encore d&apos;audit.</Empty> : (
            <ul className="flex flex-col gap-1.5">{d.lighthouse.map((l) => (
              <li key={l.name} className="flex items-center gap-2"><span className="w-32 truncate">{l.name}</span>
                <span className="h-2 flex-1 rounded bg-panel-2"><span className={`block h-2 rounded ${l.score < d.thresholds.lighthouseCrit ? "bg-crit" : l.score < d.thresholds.lighthouseWarn ? "bg-warn" : "bg-ok"}`} style={{ width: `${l.score}%` }} /></span>
                <span className="w-8 text-right tabular-nums">{l.score}</span></li>
            ))}</ul>
          )}
        </Card>
      </div>

      <Card title={`Version de Next.js des sites (dernière : ${d.nextVersions.latest ?? "inconnue"})`} className="mt-4">
        {d.nextVersions.sites.length === 0 ? <Empty>Aucun site.</Empty> : (
          <div className="flex flex-wrap gap-2">{d.nextVersions.sites.map((s) => (
            <Link key={s.id} href={`/sites/${s.id}`}><Badge tone={s.version === null ? "muted" : s.outdated ? "warn" : "ok"}>{s.name} : {s.version ?? "?"}</Badge></Link>
          ))}</div>
        )}
      </Card>
    </>
  );
}
