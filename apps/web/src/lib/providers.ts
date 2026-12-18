import "server-only";
import { experimental_taintUniqueValue as taintUniqueValue } from "react";
import { loadCredential } from "@cockpit/db";
import type { Provider, ProviderSecret } from "@cockpit/core";
import {
  createCoolifyClient, createGithubClient, createHetznerClient, createOvhClient, createPageSpeedClient,
  createResend,
} from "@cockpit/integrations";
import { env } from "@/env";
import { db } from "./db";
import { UserError } from "./action";
import { logger } from "./logger";

/** Déchiffre un secret et marque chacune de ses valeurs : React refusera de l'envoyer au navigateur. */
export async function secret<P extends Provider>(provider: P, usage: "READ" | "WRITE"): Promise<ProviderSecret<P>> {
  const s = await loadCredential(db, provider, usage);
  if (!s) throw new UserError(`Connexion ${provider} (${usage === "WRITE" ? "écriture" : "lecture"}) non configurée dans les réglages.`);
  for (const v of Object.values(s)) {
    if (typeof v === "string" && v.length >= 8) taintUniqueValue("Secret fournisseur : interdit côté client", s, v);
  }
  return s;
}

const dryRun = { dryRun: env.DRY_RUN, log: (message: string, data?: unknown) => logger.info({ data }, message) };

/**
 * Tests E2E uniquement : redirige l'API OVH vers un faux serveur local. Refusé pour tout autre hôte que
 * localhost, pour qu'une variable mal posée ne puisse jamais envoyer les identifiants ailleurs.
 */
function ovhEndpoints() {
  const raw = process.env.OVH_ENDPOINT_OVERRIDE;
  if (!raw) return {};
  const u = new URL(raw);
  if (u.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("OVH_ENDPOINT_OVERRIDE : seul un serveur local est accepté");
  return { apiBase: `${u.origin}/1.0/`, tokenUrl: `${u.origin}/auth/oauth2/` };
}

export const ovh = async (usage: "READ" | "WRITE" = "WRITE") => createOvhClient({ ...dryRun, ...ovhEndpoints(), credentials: await secret("ovh", usage) });
export const coolify = async (usage: "READ" | "WRITE" = "WRITE") => {
  const s = await secret("coolify", usage);
  return Object.assign(createCoolifyClient({ ...dryRun, baseUrl: s.baseUrl, token: s.token }), { config: { projectUuid: s.projectUuid, environmentName: s.environmentName, githubAppUuid: s.githubAppUuid } });
};
export const hetzner = async (usage: "READ" | "WRITE" = "WRITE") => createHetznerClient({ ...dryRun, token: (await secret("hetzner", usage)).token });
export const pagespeed = async () => createPageSpeedClient({ apiKey: (await secret("pagespeed", "READ")).apiKey });
export const github = async () => createGithubClient({ token: (await secret("github", "READ")).token });
export const resend = async () => createResend(await secret("resend", "READ"));
