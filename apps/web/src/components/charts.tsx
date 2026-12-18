"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// couleurs du thème (recharts ne lit pas les variables CSS)
// teintes lisibles sur les deux thèmes ; le tooltip (style CSS) suit les variables
const C = { muted: "#71717a", line: "rgb(127 127 127 / 0.18)", panel: "var(--color-panel)", ok: "#10b981", accent: "#8b5cf6", fg: "var(--color-fg)" };
const axis = { stroke: C.muted, fontSize: 11, tickLine: false, axisLine: false };
const grid = <CartesianGrid stroke={C.line} strokeDasharray="2 4" vertical={false} />;
const tip = { contentStyle: { background: C.panel, border: "1px solid var(--color-line)", borderRadius: 10, boxShadow: "0 10px 30px -10px rgb(0 0 0 / 0.6)", fontSize: 12, color: C.fg }, cursor: { fill: "rgb(127 127 127 / 0.08)" } };
const hour = (t: string) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const day = (t: string) => new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" });

export function LatencyChart({ data }: { data: { t: string; ms: number | null }[] }) {
  return (
    <div className="h-48" role="img" aria-label="Temps de réponse sur 24 heures">
      <ResponsiveContainer>
        <AreaChart data={data}>
          {grid}
          <XAxis dataKey="t" tickFormatter={hour} {...axis} minTickGap={40} />
          <YAxis unit=" ms" {...axis} width={60} />
          <Tooltip {...tip} labelFormatter={(l) => hour(String(l))} formatter={(v) => [`${String(v)} ms`, "Réponse"]} />
          <Area type="monotone" dataKey="ms" stroke={C.accent} strokeWidth={2} fill={C.accent} fillOpacity={0.15} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function UptimeChart({ data }: { data: { day: string; uptime: number | null }[] }) {
  return (
    <div className="h-48" role="img" aria-label="Disponibilité sur 30 jours">
      <ResponsiveContainer>
        <BarChart data={data}>
          {grid}
          <XAxis dataKey="day" tickFormatter={day} {...axis} minTickGap={20} />
          <YAxis domain={[90, 100]} unit=" %" {...axis} width={55} allowDataOverflow />
          <Tooltip {...tip} labelFormatter={(l) => day(String(l))} formatter={(v) => [`${String(v)} %`, "Disponibilité"]} />
          <Bar dataKey="uptime" fill={C.ok} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DailyLineChart({ data, unit, label }: { data: { day: string; value: number | null }[]; unit: string; label: string }) {
  return (
    <div className="h-48" role="img" aria-label={label}>
      <ResponsiveContainer>
        <LineChart data={data}>
          {grid}
          <XAxis dataKey="day" tickFormatter={day} {...axis} minTickGap={20} />
          <YAxis unit={unit} {...axis} width={60} />
          <Tooltip {...tip} labelFormatter={(l) => day(String(l))} formatter={(v) => [`${String(v)}${unit}`, label]} />
          <Line type="monotone" dataKey="value" stroke={C.accent} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
