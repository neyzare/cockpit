import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ReportSummary } from "@cockpit/db";
import type { Brand } from "./settings";

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica", color: "#1f2937" },
  h1: { fontSize: 18, marginBottom: 4 },
  muted: { color: "#6b7280" },
  h2: { fontSize: 13, marginTop: 18, marginBottom: 6, borderBottom: "1 solid #e5e7eb", paddingBottom: 3 },
  row: { flexDirection: "row", borderBottom: "1 solid #f3f4f6", paddingVertical: 4 },
  cell: { flex: 1 },
  kpis: { flexDirection: "row", gap: 10, marginTop: 6 },
  kpi: { flex: 1, border: "1 solid #e5e7eb", borderRadius: 4, padding: 8 },
  kpiValue: { fontSize: 16, marginTop: 2 },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, fontSize: 8, color: "#9ca3af", textAlign: "center" },
});

const monthLabel = (m: string) => new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
const date = (d: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" }).format(new Date(d));
const pct = (v: number | null) => (v === null ? "-" : `${v.toFixed(2).replace(".", ",")} %`);

function Report({ r, brand }: { r: ReportSummary; brand: Brand }) {
  return (
    <Document title={`Rapport ${r.month} - ${r.client}`} author={brand.name}>
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>Rapport de maintenance - {monthLabel(r.month)}</Text>
        <Text style={s.muted}>{r.client} · préparé par {brand.name}</Text>
        {r.sites.map((site) => (
          <View key={site.domain} wrap={false}>
            <Text style={s.h2}>{site.name} ({site.domain})</Text>
            <View style={s.kpis}>
              <View style={s.kpi}><Text style={s.muted}>Disponibilité</Text><Text style={s.kpiValue}>{pct(site.uptimePct)}</Text></View>
              <View style={s.kpi}><Text style={s.muted}>Temps de réponse moyen</Text><Text style={s.kpiValue}>{site.avgLatencyMs === null ? "-" : `${site.avgLatencyMs} ms`}</Text></View>
              <View style={s.kpi}><Text style={s.muted}>Performance (Lighthouse)</Text><Text style={s.kpiValue}>{site.lighthouse ?? "-"}/100</Text></View>
              <View style={s.kpi}><Text style={s.muted}>Certificat HTTPS</Text><Text style={s.kpiValue}>{site.certDaysLeft === null ? "-" : `${site.certDaysLeft} j`}</Text></View>
            </View>
            <Text style={{ marginTop: 8 }}>
              {site.incidents.length === 0 ? "Aucun incident ce mois-ci." : `${site.incidents.length} incident(s), ${site.downtimeMin} min d'indisponibilité au total.`}
            </Text>
            {site.incidents.map((i) => (
              <View key={i.startedAt} style={s.row}>
                <Text style={s.cell}>{date(i.startedAt)}</Text>
                <Text style={[s.cell, { flex: 3 }]}>{i.title}</Text>
                <Text style={s.cell}>{i.durationMin === null ? "en cours" : `${i.durationMin} min`}</Text>
              </View>
            ))}
          </View>
        ))}
        <Text style={s.h2}>Échéances à venir</Text>
        {r.deadlines.length === 0 ? <Text>Aucune échéance dans les 60 prochains jours.</Text> : r.deadlines.map((d) => (
          <View key={d.label} style={s.row}><Text style={[s.cell, { flex: 3 }]}>{d.label}</Text><Text style={s.cell}>{date(d.date)}</Text></View>
        ))}
        <Text style={s.footer} fixed>{[brand.name, brand.email, brand.phone, brand.website].filter(Boolean).join(" · ")}</Text>
      </Page>
    </Document>
  );
}

export function renderReportPdf(r: ReportSummary, brand: Brand) {
  return renderToBuffer(<Report r={r} brand={brand} />);
}
