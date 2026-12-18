import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variants: Record<Variant, string> = {
  primary: "bg-accent text-black hover:bg-accent/90",
  secondary: "bg-panel-2 border border-line hover:bg-line",
  danger: "bg-crit text-white hover:bg-crit/90",
  ghost: "hover:bg-panel-2",
};
const btn = "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 disabled:pointer-events-none";

export function Button({ variant = "secondary", className, ...p }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...p} className={cx(btn, variants[variant], className)} />;
}

export function ButtonLink({ variant = "secondary", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...p} className={cx(btn, variants[variant], className)} />;
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-lg border border-line bg-panel", className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          <div className="flex gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export type Tone = "ok" | "warn" | "crit" | "muted" | "accent";
const tones: Record<Tone, string> = {
  ok: "bg-ok/15 text-ok border-ok/30",
  warn: "bg-warn/15 text-warn border-warn/30",
  crit: "bg-crit/15 text-crit border-crit/30",
  muted: "bg-panel-2 text-muted border-line",
  accent: "bg-accent/15 text-accent border-accent/30",
};
export function Badge({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx("inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

export const statusTone = (s: string | null | undefined): Tone => (s === "OK" ? "ok" : s === "WARN" ? "warn" : s === "CRIT" ? "crit" : "muted");
const statusLabel: Record<string, string> = { OK: "OK", WARN: "Attention", CRIT: "Critique", UNKNOWN: "Inconnu" };

export function StatusDot({ status }: { status: string | null | undefined }) {
  const color = status === "OK" ? "bg-ok" : status === "WARN" ? "bg-warn" : status === "CRIT" ? "bg-crit" : "bg-muted";
  return <span role="img" aria-label={statusLabel[status ?? "UNKNOWN"] ?? "Inconnu"} className={cx("inline-block size-2.5 rounded-full", color)} />;
}

export function Field({ label, name, error, hint, ...p }: ComponentProps<"input"> & { label: string; error?: string; hint?: string }) {
  const id = p.id ?? name;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted">{label}</label>
      <input id={id} name={name} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-err` : undefined} {...p}
        className="rounded-md border border-line bg-bg px-2.5 py-1.5 text-sm outline-none focus:border-accent aria-invalid:border-crit" />
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-err`} className="text-xs text-crit">{error}</p>}
    </div>
  );
}

export function Select({ label, name, children, ...p }: ComponentProps<"select"> & { label: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={p.id ?? name} className="text-xs text-muted">{label}</label>
      <select id={p.id ?? name} name={name} {...p} className="rounded-md border border-line bg-bg px-2.5 py-1.5 text-sm">{children}</select>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold">{title}</h1>
        {subtitle && <p className="text-muted">{subtitle}</p>}
      </div>
      <div className="flex gap-2">{actions}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-muted">{children}</p>;
}

export function Alert({ tone = "warn", children }: { tone?: Tone; children: ReactNode }) {
  return <div role="status" className={cx("rounded-md border px-3 py-2", tones[tone])}>{children}</div>;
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
