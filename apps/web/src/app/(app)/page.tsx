import Link from "next/link";
import { formatEuros } from "@cockpit/core";
import { DailyLineChart, UptimeChart } from "@/components/charts";
import { Alert, Badge, Card, Empty, StatusDot, cx, fmtAgo, fmtDateTime, type Tone } from "@/components/ui";
import { dashboardData } from "@/lib/dal/dashboard";
import { requirePageUser } from "@/lib/dal/session";

export const metadata = { title: "Tableau de bord" };
const dayTone = (d: number | null, warn: number, crit: number): Tone => (d === null ? "muted" : d < crit ? "crit" : d < warn ? "warn" : "muted");

function since(d: Date) {
  const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60_000));
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${Math.round(min / 1440)} j`;
}

export default async function Dashboard() {
  await requirePageUser();
  const d = await dashboardData();
  const stale = d.syncs.filter((s) => !s.ok || !s.at || Date.now() - new Date(s.at).getTime() > 2 * 3600_000);
  const hour = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(new Date());

  return (
    <>
      <header className="rise mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-tint/10 bg-tint/[0.04] px-3 py-0.5 text-xs text-muted">
            <span className="size-1.5 animate-pulse rounded-full bg-ok" aria-hidden />En direct, {hour}
          </p>
          <h1 className="display text-gradient text-[clamp(1.8rem,3vw,2.4rem)]">Tableau de bord</h1>
        </div>
        <p className="text-muted">{d.cards.length} site{d.cards.length > 1 ? "s" : ""} suivi{d.cards.length > 1 ? "s" : ""}</p>
      </header>

      <section aria-label="Chiffres du mois" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ["Facturé ce mois", formatEuros(d.totals.revenue), ""],
          ["Coûts", formatEuros(d.totals.cost), ""],
          ["Marge", formatEuros(d.totals.margin), d.totals.margin < 0 ? "text-crit" : "text-gradient-accent"],
          ["Incidents ouverts", String(d.openIncidents.length), d.openIncidents.length ? "text-crit" : "text-ok"],
        ] as const).map(([label, value, cls]) => (
          <div key={label} className="glass rise rounded-[var(--radius-panel)] p-4">
            <p className="text-xs text-muted">{label}</p>
            <p className={cx("mt-1.5 text-2xl font-semibold tracking-tight tabular-nums", cls)}>{value}</p>
          </div>
        ))}
      </section>

      {stale.length > 0 && (
        <div className="mb-6 flex flex-col gap-2">
          {stale.map((s) => (
            <Alert key={s.key} tone="muted">Données {s.key} en cache : dernière synchro réussie {s.at ? fmtAgo(s.at) : "jamais"}{s.error ? ` (${s.error})` : ""}.</Alert>
          ))}
        </div>
      )}

      <section className="mb-10 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card title={d.openIncidents.length === 0 ? "Aucun incident en cours" : `${d.openIncidents.length} incident${d.openIncidents.length > 1 ? "s" : ""} en cours`}>
          {d.openIncidents.length === 0 ? (
            <p className="flex items-center gap-2 text-muted"><StatusDot status="OK" />Tous les sites répondent.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {d.openIncidents.map((i) => {
                const crit = i.severity === "CRITICAL";
                const href = i.site ? `/sites/${i.site.id}` : i.server ? `/servers/${i.server.id}` : "/incidents";
                return (
                  <li key={i.id}>
                    <Link href={href} className={cx("flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors",
                      crit ? "border-crit/25 bg-crit/[0.06] hover:bg-crit/10" : "border-warn/20 bg-warn/[0.05] hover:bg-warn/10")}>
                      <StatusDot status={crit ? "CRIT" : "WARN"} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{i.title}</span>
                        <span className="block truncate text-xs text-muted">{i.site?.name ?? i.server?.name ?? ""}{i.acknowledgedAt ? ", acquitté" : ""}</span>
                      </span>
                      <span className="font-mono text-xs tabular-nums text-muted">{since(i.startedAt)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Échéances à 30 jours">
          {d.deadlines.length === 0 ? <p className="text-muted">Rien à renouveler.</p> : (
            <ul className="divide-y divide-tint/5">
              {d.deadlines.slice(0, 6).map((x) => (
                <li key={x.label} className="flex items-center justify-between gap-3 py-2">
                  <span className={x.critical ? "text-crit" : ""}>{x.label}</span>
                  <Badge tone={x.critical ? "crit" : "warn"}>{x.days === null ? "?" : `${x.days} j`}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <section aria-labelledby="sites" className="mb-10">
        <h2 id="sites" className="mb-3 text-sm font-medium text-fg/90">Sites</h2>
        {d.cards.length === 0 ? <Empty>Aucun site suivi. <Link className="text-accent underline-offset-2 hover:underline" href="/sites/new">Ajouter le premier site</Link></Empty> : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3">
            {d.cards.map((c) => (
              <Link key={c.id} href={`/sites/${c.id}`}
                className={cx("glass glass-hover rise group rounded-[var(--radius-panel)] p-4",
                  c.status === "CRIT" ? "!border-crit/40" : c.status === "WARN" ? "!border-warn/30" : "")}>
                <div className="flex items-center gap-2.5">
                  <StatusDot status={c.status} />
                  <strong className="truncate text-[15px] font-medium tracking-tight">{c.name}</strong>
                </div>
                <p className="mb-3 mt-0.5 truncate pl-5 text-[13px] text-muted">{c.domain}, {c.client}</p>
                <div className="flex flex-wrap gap-1.5 pl-5">
                  <Badge>{c.latency !== null ? `${c.latency} ms` : "- ms"}</Badge>
                  <Badge tone={dayTone(c.domainDays, d.thresholds.domainWarnDays, d.thresholds.domainCritDays)}>domaine {c.domainDays ?? "?"} j</Badge>
                  <Badge tone={dayTone(c.certDays, d.thresholds.tlsWarnDays, d.thresholds.tlsCritDays)}>TLS {c.certDays ?? "?"} j</Badge>
                  {c.lighthouse !== null && <Badge tone={c.lighthouse < d.thresholds.lighthouseCrit ? "crit" : c.lighthouse < d.thresholds.lighthouseWarn ? "warn" : "ok"}>Lighthouse {c.lighthouse}</Badge>}
                  {c.wrongServer && <Badge tone="warn">serveur non « clients »</Badge>}
                </div>
                <p className="mt-3 truncate pl-5 text-xs text-muted">{c.lastIncident ? `Dernier incident le ${fmtDateTime(c.lastIncident.startedAt)}` : "Aucun incident"}</p>
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Disponibilité sur 30 jours">{d.uptime.length ? <UptimeChart data={d.uptime} /> : <Empty>Les agrégats apparaissent après le premier jour de mesures.</Empty>}</Card>
        <Card title="Temps de réponse moyen">{d.latency.length ? <DailyLineChart data={d.latency} unit=" ms" label="Temps de réponse" /> : <Empty>Pas encore de mesures.</Empty>}</Card>
        <Card title="Lighthouse mobile">
          {d.lighthouse.length === 0 ? <Empty>Pas encore d&apos;audit.</Empty> : (
            <ul className="flex flex-col gap-2.5">{d.lighthouse.map((l) => (
              <li key={l.name} className="grid grid-cols-[minmax(0,8rem)_1fr_2.5rem] items-center gap-3">
                <span className="truncate">{l.name}</span>
                <span className="h-1.5 rounded-full bg-tint/[0.06]"><span className={cx("block h-1.5 rounded-full", l.score < d.thresholds.lighthouseCrit ? "bg-crit" : l.score < d.thresholds.lighthouseWarn ? "bg-warn" : "bg-gradient-to-r from-emerald-400 to-cyan-400")} style={{ width: `${l.score}%` }} /></span>
                <span className="text-right font-semibold tabular-nums">{l.score}</span>
              </li>
            ))}</ul>
          )}
        </Card>
      </div>

      <Card title={`Next.js des sites (dernière version : ${d.nextVersions.latest ?? "inconnue"})`} className="mt-4">
        {d.nextVersions.sites.length === 0 ? <Empty>Aucun site.</Empty> : (
          <div className="flex flex-wrap gap-2">{d.nextVersions.sites.map((s) => (
            <Link key={s.id} href={`/sites/${s.id}`}><Badge tone={s.version === null ? "muted" : s.outdated ? "warn" : "ok"}>{s.name} {s.version ?? "?"}</Badge></Link>
          ))}</div>
        )}
      </Card>
    </>
  );
}
