import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

// Polices auto-hébergées par next/font (CSP font-src 'self')
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Cockpit", template: "%s - Cockpit" },
  robots: { index: false, follow: false },
};

/** Rendu dynamique partout : la CSP à nonce l'exige (un nonce par requête). */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const light = (await cookies()).get("theme")?.value === "light";
  return (
    <html lang="fr" className={`${geist.variable} ${geistMono.variable}${light ? " light" : ""}`}>
      <body>{children}</body>
    </html>
  );
}
