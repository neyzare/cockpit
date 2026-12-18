import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto mt-24 max-w-md text-center">
      <h1 className="text-lg font-semibold">Page introuvable</h1>
      <Link className="mt-4 inline-block text-accent" href="/">Retour au tableau de bord</Link>
    </main>
  );
}
