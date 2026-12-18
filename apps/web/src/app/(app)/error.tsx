"use client";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-crit/40 bg-crit/10 p-4">
      <p className="font-semibold">Cette page n&apos;a pas pu être affichée.</p>
      <p className="text-muted">Réf. {error.digest ?? "inconnue"}. Les données d&apos;un fournisseur sont peut-être indisponibles.</p>
      <button className="mt-3 rounded-md border border-line px-3 py-1.5" onClick={reset}>Réessayer</button>
    </div>
  );
}
