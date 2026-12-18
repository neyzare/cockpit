import Link from "next/link";
import { CommandPalette } from "@/components/command-palette";
import { Nav } from "@/components/nav";
import { env } from "@/env";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/dal/session";
import { SignOut } from "./sign-out";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageUser();
  const openIncidents = await db.incident.count({ where: { resolvedAt: null } });
  return (
    <div className="grid min-h-screen grid-cols-[220px_1fr]">
      <aside className="flex flex-col gap-4 border-r border-line bg-panel p-3">
        <Link href="/" className="px-2 text-base font-semibold">Cockpit</Link>
        <CommandPalette />
        <Nav openIncidents={openIncidents} />
        <div className="mt-auto flex flex-col gap-2 px-2 text-xs text-muted">
          {env.DRY_RUN && <span className="rounded bg-warn/15 px-2 py-1 text-warn">Mode dry-run actif</span>}
          <span className="truncate">{actor.email}</span>
          <SignOut />
        </div>
      </aside>
      <main id="contenu" className="min-w-0 p-6">{children}</main>
    </div>
  );
}
