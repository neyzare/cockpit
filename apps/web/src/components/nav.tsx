"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, AlertTriangle, FileClock, Globe, LayoutDashboard, Server, Settings, Users } from "lucide-react";
import { cx } from "./ui";

const items = [
  { href: "/", label: "Tableau de bord", icon: LayoutDashboard },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/domains", label: "Domaines", icon: Globe },
  { href: "/sites", label: "Sites", icon: Activity },
  { href: "/servers", label: "Serveurs", icon: Server },
  { href: "/incidents", label: "Incidents", icon: AlertTriangle },
  { href: "/audit", label: "Journal d'audit", icon: FileClock },
  { href: "/settings", label: "Réglages", icon: Settings },
];

export function Nav({ openIncidents }: { openIncidents: number }) {
  const path = usePathname();
  return (
    <nav aria-label="Navigation principale" className="flex flex-col gap-1">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cx(
              "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13.5px] transition-colors",
              active ? "bg-tint/[0.07] font-medium text-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] before:absolute before:-left-4 before:top-1.5 before:bottom-1.5 before:w-0.5 before:rounded-full before:bg-gradient-to-b before:from-accent before:to-accent-2" : "text-muted hover:bg-tint/[0.04] hover:text-fg",
            )}>
            <Icon className={cx("size-4", active ? "text-accent" : "text-muted/70 group-hover:text-fg")} strokeWidth={1.8} aria-hidden />
            <span className="flex-1">{label}</span>
            {href === "/incidents" && openIncidents > 0 && (
              <span className="rounded-md bg-crit/15 px-1.5 text-[11px] font-medium text-crit ring-1 ring-crit/30" aria-label={`${openIncidents} en cours`}>{openIncidents}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
