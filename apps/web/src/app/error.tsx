"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto mt-24 max-w-md text-center">
      <h1 className="text-lg font-semibold">Une erreur est survenue</h1>
      <p className="mt-2 text-muted">Réf. {error.digest ?? "inconnue"}</p>
      <button className="mt-4 rounded-md border border-line px-3 py-1.5" onClick={reset}>Réessayer</button>
    </main>
  );
}
