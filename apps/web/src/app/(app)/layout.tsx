import Link from "next/link";
import { CommandPalette } from "@/components/command-palette";
import { Nav } from "@/components/nav";
import { StatusDot } from "@/components/ui";
import { env } from "@/env";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";
import { ThemeToggle } from "@/components/theme-toggle";
import { SignOut } from "./sign-out";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageUser();
  const [openIncidents, critical, sites] = await Promise.all([
    db.incident.count({ where: { resolvedAt: null } }),
    db.incident.count({ where: { resolvedAt: null, severity: "CRITICAL" } }),
    db.site.count(),
  ]);
  const health = critical > 0 ? "CRIT" : openIncidents > 0 ? "WARN" : sites > 0 ? "OK" : "UNKNOWN";
  const healthText = critical > 0 ? `${critical} incident${critical > 1 ? "s" : ""} critique${critical > 1 ? "s" : ""}`
    : openIncidents > 0 ? `${openIncidents} point${openIncidents > 1 ? "s" : ""} à surveiller`
    : sites > 0 ? `${sites} site${sites > 1 ? "s" : ""}, tout répond` : "Aucun site suivi";

  return (
    <div className="grid min-h-screen grid-cols-1 md:grid-cols-[240px_1fr]">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-ink">Aller au contenu</a>
      <aside className="flex flex-col gap-5 border-b border-tint/[0.06] bg-panel/60 px-4 py-5 backdrop-blur-xl md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r">
        <div className="px-1.5">
          <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-lg bg-gradient-to-br from-violet-500 via-indigo-500 to-cyan-400 text-[13px] font-bold text-white shadow-[0_0_20px_-4px_rgb(139_92_246/0.8)]">C</span>
            Cockpit
          </Link>
          <p className="mt-3 flex items-center gap-2 rounded-lg border border-tint/[0.06] bg-tint/[0.02] px-2.5 py-1.5 text-xs text-muted"><StatusDot status={health} />{healthText}</p>
        </div>
        <CommandPalette />
        <Nav openIncidents={openIncidents} />
        <div className="mt-auto flex flex-col gap-3 text-xs text-muted">
          {env.DRY_RUN && (
            <p className="hazard rounded-lg border border-warn/40 px-3 py-2 text-warn">
              <strong className="block font-semibold">Mode dry-run</strong>
              Aucune écriture chez OVH, Coolify ou Hetzner.
            </p>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-tint/[0.06] px-1.5 pt-3">
            <span className="truncate" title={actor.email}>{actor.email}</span>
            <span className="flex items-center gap-1"><ThemeToggle /><SignOut /></span>
          </div>
        </div>
      </aside>
      <main id="contenu" className="min-w-0 px-5 py-7 md:px-10 md:py-10">
        <div className="mx-auto max-w-[1280px]">{children}</div>
      </main>
    </div>
  );
}
