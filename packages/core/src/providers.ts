import { z } from "zod";

/**
 * Format des secrets fournisseurs (stockés chiffrés en base, jamais dans l'environnement).
 * READ = utilisable par le worker (lecture seule côté infra, ou envoi d'alertes), WRITE = interface uniquement.
 */
const httpsUrl = z.url({ protocol: /^https$/ });
const anyUrl = z.url({ protocol: /^https?$/ });

export const providerSecretSchemas = {
  ovh: z.object({ clientId: z.string().min(1), clientSecret: z.string().min(1) }),
  coolify: z.object({
    baseUrl: anyUrl,
    token: z.string().min(1),
    projectUuid: z.string().optional(),
    environmentName: z.string().default("production"),
    githubAppUuid: z.string().optional(),
  }),
  hetzner: z.object({ token: z.string().min(1) }),
  pagespeed: z.object({ apiKey: z.string().min(1) }),
  github: z.object({ token: z.string().min(1) }),
  resend: z.object({ apiKey: z.string().min(1), from: z.string().min(3) }),
  ntfy: z.object({ url: anyUrl, topic: z.string().min(1), token: z.string().optional() }),
  telegram: z.object({ botToken: z.string().min(1), chatId: z.string().min(1) }),
  webhook: z.object({ url: httpsUrl, secret: z.string().min(32) }),
} as const;

export type Provider = keyof typeof providerSecretSchemas;
export type ProviderSecret<P extends Provider> = z.infer<(typeof providerSecretSchemas)[P]>;
export const PROVIDERS = Object.keys(providerSecretSchemas) as Provider[];

export const PROVIDER_LABELS: Record<Provider, string> = {
  ovh: "OVHcloud (compte de service OAuth2)",
  coolify: "Coolify",
  hetzner: "Hetzner Cloud",
  pagespeed: "PageSpeed Insights",
  github: "GitHub (lecture des dépôts)",
  resend: "Resend (email)",
  ntfy: "ntfy (push)",
  telegram: "Telegram",
  webhook: "Webhook signé (assistant WhatsApp)",
};

/** Fournisseurs dont le jeton d'écriture n'est jamais confié au worker. */
export const WRITE_CAPABLE: Provider[] = ["ovh", "coolify", "hetzner"];
