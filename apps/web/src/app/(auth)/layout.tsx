export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden px-6 py-16">
      {/* halo derrière la carte */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/3 size-[36rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-tr from-violet-600/30 via-indigo-500/20 to-cyan-400/20 blur-3xl" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-violet-500 via-indigo-500 to-cyan-400 text-lg font-bold text-white shadow-[0_0_40px_-6px_rgb(139_92_246/0.9)]">C</span>
          <p className="rounded-full border border-tint/10 bg-tint/[0.04] px-3 py-0.5 text-xs text-muted">Accès réservé via Tailscale</p>
        </div>
        <div className="glass rise rounded-2xl p-7">{children}</div>
      </div>
    </main>
  );
}
