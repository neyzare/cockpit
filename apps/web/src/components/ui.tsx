import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variants: Record<Variant, string> = {
  primary: "bg-gradient-to-b from-violet-500 to-indigo-600 text-white font-medium shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_8px_24px_-8px_rgb(139_92_246/0.7)] hover:brightness-110 active:scale-[0.98]",
  secondary: "border border-tint/10 bg-tint/[0.04] text-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] hover:border-tint/20 hover:bg-tint/[0.08]",
  danger: "bg-gradient-to-b from-rose-500 to-rose-600 text-white font-medium shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_8px_24px_-8px_rgb(244_63_94/0.6)] hover:brightness-110 active:scale-[0.98]",
  ghost: "text-muted hover:bg-tint/[0.06] hover:text-fg",
};
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm transition-all disabled:opacity-40 disabled:pointer-events-none";

export function Button({ variant = "secondary", className, ...p }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...p} className={cx(btn, variants[variant], className)} />;
}

export function ButtonLink({ variant = "secondary", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...p} className={cx(btn, variants[variant], className)} />;
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("glass rise rounded-[var(--radius-panel)]", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 px-5 pt-4">
          <h2 className="text-sm font-medium tracking-tight text-fg/90">{title}</h2>
          <div className="flex gap-2">{actions}</div>
        </header>
      )}
      <div className="px-5 pb-5 pt-3">{children}</div>
    </section>
  );
}

export type Tone = "ok" | "warn" | "crit" | "muted" | "accent";
const tones: Record<Tone, string> = {
  ok: "bg-ok/10 text-ok border-ok/20",
  warn: "bg-warn/12 text-warn border-warn/30",
  crit: "bg-crit/15 text-crit border-crit/35",
  muted: "bg-tint/[0.04] text-muted border-tint/10",
  accent: "bg-accent/12 text-accent border-accent/30",
};
export function Badge({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx("inline-flex items-center whitespace-nowrap rounded-md border px-1.5 py-px text-[11.5px] font-medium", tones[tone])}>{children}</span>;
}

export const statusTone = (s: string | null | undefined): Tone => (s === "OK" ? "ok" : s === "WARN" ? "warn" : s === "CRIT" ? "crit" : "muted");
const statusLabel: Record<string, string> = { OK: "OK", WARN: "Attention", CRIT: "Critique", UNKNOWN: "Inconnu" };

export function StatusDot({ status }: { status: string | null | undefined }) {
  // voyant : halo plus large quand ça brûle
  const color = status === "OK" ? "bg-ok shadow-[0_0_0_3px_rgb(52_211_153/0.15),0_0_10px_rgb(52_211_153/0.6)]"
    : status === "WARN" ? "bg-warn shadow-[0_0_0_3px_rgb(251_191_36/0.15),0_0_10px_rgb(251_191_36/0.6)]"
    : status === "CRIT" ? "animate-pulse bg-crit shadow-[0_0_0_4px_rgb(251_113_133/0.2),0_0_14px_rgb(251_113_133/0.8)]"
    : "bg-muted/50";
  return <span role="img" aria-label={statusLabel[status ?? "UNKNOWN"] ?? "Inconnu"} className={cx("inline-block size-2 shrink-0 rounded-full", color)} />;
}

export function Field({ label, name, error, hint, ...p }: ComponentProps<"input"> & { label: string; error?: string; hint?: string }) {
  const id = p.id ?? name;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] text-muted">{label}</label>
      <input id={id} name={name} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-err` : undefined} {...p}
        className="rounded-lg border border-tint/10 bg-tint/[0.03] px-3 py-2 text-sm text-fg outline-none transition-all placeholder:text-muted/50 hover:border-tint/20 focus:border-accent/70 focus:ring-4 focus:ring-accent/15 aria-invalid:border-crit" />
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-err`} className="text-xs text-crit">{error}</p>}
    </div>
  );
}

export function Select({ label, name, children, ...p }: ComponentProps<"select"> & { label: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={p.id ?? name} className="text-[13px] text-muted">{label}</label>
      <select id={p.id ?? name} name={name} {...p} className="rounded-lg border border-tint/10 bg-panel px-3 py-2 text-sm text-fg outline-none transition-all hover:border-tint/20 focus:border-accent/70 focus:ring-4 focus:ring-accent/15">{children}</select>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="display text-gradient text-[clamp(1.8rem,3vw,2.4rem)]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-[70ch] text-muted">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-tint/10 bg-tint/[0.015] px-4 py-8 text-center text-muted">{children}</p>;
}

export function Alert({ tone = "warn", children }: { tone?: Tone; children: ReactNode }) {
  return <div role="status" className={cx("rounded-xl border px-4 py-2.5", tones[tone])}>{children}</div>;
}

export function Dl({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd>{v ?? "-"}</dd>
        </div>
      ))}
    </dl>
  );
}

export const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" }).format(new Date(d)) : "-";
export const fmtDateTime = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(d)) : "-";
export function fmtAgo(d: Date | string | null | undefined) {
  if (!d) return "jamais";
  const min = Math.round((Date.now() - new Date(d).getTime()) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 48 * 60) return `il y a ${Math.round(min / 60)} h`;
  return `il y a ${Math.round(min / 1440)} j`;
}
export { cx };
