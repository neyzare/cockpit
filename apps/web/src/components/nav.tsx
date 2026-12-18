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
    <nav aria-label="Navigation principale" className="flex flex-col gap-0.5">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cx("flex items-center gap-2 rounded-md px-2.5 py-1.5 text-muted hover:bg-panel-2 hover:text-fg", active && "bg-panel-2 text-fg")}>
            <Icon className="size-4" aria-hidden />
            <span className="flex-1">{label}</span>
            {href === "/incidents" && openIncidents > 0 && <span className="rounded bg-crit px-1.5 text-xs text-white">{openIncidents}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
