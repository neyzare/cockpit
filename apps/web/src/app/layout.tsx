import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Cockpit", template: "%s · Cockpit" },
  robots: { index: false, follow: false },
};

/** Rendu dynamique partout : la CSP à nonce l'exige (un nonce par requête). */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
