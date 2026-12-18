import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// .env unique à la racine du monorepo (Next ne lit que celui du dossier de l'app) ; n'écrase pas l'environnement existant
const rootEnv = path.resolve(import.meta.dirname, "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const appUrl = new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000");

/** En-têtes statiques (la CSP avec nonce est posée par proxy.ts). */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  productionBrowserSourceMaps: false,
  transpilePackages: ["@cockpit/core", "@cockpit/crypto", "@cockpit/db", "@cockpit/integrations", "@cockpit/audit-vitrine"],
  serverExternalPackages: ["pg-boss", "pino", "@react-pdf/renderer"],
  experimental: {
    taint: true,
    serverActions: { allowedOrigins: [appUrl.host], bodySizeLimit: "1mb" },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
