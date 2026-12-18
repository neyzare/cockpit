"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const axis = { stroke: "#8b93a1", fontSize: 11 };
const grid = <CartesianGrid stroke="#262b33" vertical={false} />;
const tip = { contentStyle: { background: "#12151a", border: "1px solid #262b33", fontSize: 12 } };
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
          <Area type="monotone" dataKey="ms" stroke="#60a5fa" fill="#60a5fa22" isAnimationActive={false} />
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
          <Bar dataKey="uptime" fill="#22c55e" isAnimationActive={false} />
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
          <Line type="monotone" dataKey="value" stroke="#60a5fa" dot={false} isAnimationActive={false} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
