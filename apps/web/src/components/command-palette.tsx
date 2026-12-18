"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { search, type SearchHit } from "@/actions/search";

/** Recherche globale ⌘K / Ctrl+K : clients, domaines, sites. */
export function CommandPalette() {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [, start] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQ("");
        setHits([]);
        ref.current?.showModal();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => start(async () => {
      const r = await search({ q });
      if (r.ok) { setHits(r.data); setActive(0); }
    }), 150);
    return () => clearTimeout(t);
  }, [q]);

  const go = (h: SearchHit | undefined) => {
    if (!h) return;
    ref.current?.close();
    router.push(h.href);
  };

  return (
    <>
      <button onClick={() => ref.current?.showModal()} className="flex w-full items-center justify-between rounded-lg border border-tint/10 bg-tint/[0.03] px-3 py-1.5 text-left text-[13px] text-muted transition-colors hover:border-tint/20 hover:text-fg">
        Rechercher <kbd className="rounded-md border border-tint/10 bg-tint/5 px-1.5 font-sans text-[11px]">⌘K</kbd>
      </button>
      <dialog ref={ref} aria-label="Recherche globale" className="m-auto mt-24 w-full max-w-lg rounded-2xl bg-panel/95 p-0 text-fg backdrop-blur-xl">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, domaine, site…" aria-label="Rechercher"
          role="combobox" aria-expanded={hits.length > 0} aria-controls="search-results" aria-activedescendant={hits[active] ? `hit-${active}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === "Enter") go(hits[active]);
          }}
          className="w-full border-b border-tint/8 bg-transparent px-5 py-4 text-base outline-none placeholder:text-muted/60" />
        <ul id="search-results" role="listbox" className="max-h-80 overflow-auto p-1">
          {hits.map((h, i) => (
            <li key={h.href} id={`hit-${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onClick={() => go(h)}
              className={`flex cursor-pointer justify-between rounded-lg px-3 py-2 ${i === active ? "bg-accent/15 text-fg" : ""}`}>
              <span>{h.label}</span><span className={`text-xs ${i === active ? "text-accent" : "text-muted"}`}>{h.kind}</span>
            </li>
          ))}
          {q.trim().length >= 2 && hits.length === 0 && <li className="px-3 py-2 text-muted">Aucun résultat</li>}
        </ul>
      </dialog>
    </>
  );
}
