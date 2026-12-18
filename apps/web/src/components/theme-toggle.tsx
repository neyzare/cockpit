"use client";
import { Moon, Sun } from "lucide-react";

/** Bascule clair/sombre : classe sur <html> + cookie lu par le layout racine (pas de flash au rechargement). */
export function ThemeToggle() {
  const toggle = () => {
    const light = document.documentElement.classList.toggle("light");
    document.cookie = `theme=${light ? "light" : "dark"}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <button onClick={toggle} aria-label="Basculer le thème clair ou sombre" title="Thème clair / sombre"
      className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-tint/[0.06] hover:text-fg">
      <Sun className="hidden size-4 [.light_&]:block" aria-hidden />
      <Moon className="size-4 [.light_&]:hidden" aria-hidden />
    </button>
  );
}
