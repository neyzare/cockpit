"use server";
import { z } from "zod";
import { idSchema, siteMonitoringSchema } from "@cockpit/core";
import { ensureChecks } from "@cockpit/db";
import { env } from "@/env";
import { defineAction, UserError } from "@/lib/action";
import { db } from "@/lib/db";
import { coolify } from "@/lib/providers";

const envKey = z.string().regex(/^[A-Z_][A-Z0-9_]{0,127}$/, "Nom de variable invalide (MAJUSCULES_ET_UNDERSCORES)");

/** Lignes KEY=VALUE -> paires validées. */
function parseEnv(text: string) {
  return text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
    const i = l.indexOf("=");
    if (i < 1) throw new UserError(`Ligne invalide : ${l.slice(0, 40)}`);
    const key = envKey.safeParse(l.slice(0, i).trim());
    if (!key.success) throw new UserError(`Nom invalide : ${l.slice(0, i).slice(0, 40)}`);
    return { key: key.data, value: l.slice(i + 1) };
  });
}

const createSchema = z.object({
  mode: z.enum(["new", "link"]),
  name: z.string().trim().min(2).max(100),
  clientId: idSchema,
  domainId: idSchema,
  serverId: idSchema,
  repoUrl: z.url({ protocol: /^https$/ }).optional().or(z.literal("").transform(() => undefined)),
  branch: z.string().trim().regex(/^[\w./-]{1,100}$/).default("main"),
  coolifyAppUuid: z.string().trim().max(64).optional().or(z.literal("").transform(() => undefined)),
  envs: z.string().max(20_000).default(""),
}).merge(siteMonitoringSchema);

/** Création d'un site : app Coolify depuis le dépôt modèle (ou rattachement d'une app existante), checks par défaut, déploiement. */
export const createSite = defineAction({ name: "site.create", schema: createSchema, stepUp: true }, async (input, ctx) => {
  const [domain, server] = await Promise.all([
    db.domain.findUniqueOrThrow({ where: { id: input.domainId } }),
    db.server.findUniqueOrThrow({ where: { id: input.serverId } }),
  ]);
  if (domain.clientId && domain.clientId !== input.clientId) throw new UserError("Ce domaine appartient à un autre client.");
  const envs = parseEnv(input.envs);
  const c = await coolify("WRITE");
  let appUuid = input.coolifyAppUuid ?? null;
  if (input.mode === "new") {
    if (!input.repoUrl) throw new UserError("Dépôt requis.");
    if (!server.coolifyServerUuid) throw new UserError("Ce serveur n'est pas relié à Coolify (synchro Coolify à lancer).");
    if (!c.config.projectUuid) throw new UserError("Projet Coolify non configuré dans les réglages.");
    appUuid = await c.createApplication({
      projectUuid: c.config.projectUuid, serverUuid: server.coolifyServerUuid, environmentName: c.config.environmentName, githubAppUuid: c.config.githubAppUuid,
      gitRepository: input.repoUrl, gitBranch: input.branch, name: input.name, domains: `https://${domain.name},https://www.${domain.name}`,
    });
    for (const e of envs) await c.upsertEnv(appUuid, e.key, e.value, false);
  } else if (!appUuid) throw new UserError("Choisis l'application Coolify à rattacher.");

  const site = await db.site.create({
    data: {
      name: input.name, clientId: input.clientId, domainId: input.domainId, serverId: input.serverId,
      coolifyAppUuid: env.DRY_RUN && input.mode === "new" ? null : appUuid, repoUrl: input.repoUrl, branch: input.branch,
      keyword: input.keyword ?? null, expectedIpv4: input.expectedIpv4 ?? server.ipv4, expectedIpv6: input.expectedIpv6 ?? null, hasContactForm: input.hasContactForm,
    },
  });
  if (!domain.clientId) await db.domain.update({ where: { id: domain.id }, data: { clientId: input.clientId } });
  await ensureChecks(db, site.id);
  if (input.mode === "new" && appUuid) {
    const dep = await c.deploy(appUuid);
    if (dep && !env.DRY_RUN) await db.deployment.create({ data: { siteId: site.id, coolifyUuid: dep, status: "QUEUED", startedAt: new Date() } });
  }
  ctx.audit = { targetType: "site", targetId: site.id, after: { ...input, envs: envs.map((e) => e.key) } };
  return { id: site.id, warning: server.role !== "CLIENTS" ? "Attention : ce serveur n'est pas étiqueté « clients »." : null };
});

async function appOf(siteId: string) {
  const site = await db.site.findUniqueOrThrow({ where: { id: siteId } });
  if (!site.coolifyAppUuid) throw new UserError("Site non relié à une application Coolify.");
  return { site, uuid: site.coolifyAppUuid };
}

export const redeploySite = defineAction({ name: "site.redeploy", schema: z.object({ siteId: idSchema }) }, async ({ siteId }, ctx) => {
  const { uuid } = await appOf(siteId);
  const dep = await (await coolify("WRITE")).deploy(uuid);
  if (dep && !env.DRY_RUN) await db.deployment.upsert({ where: { coolifyUuid: dep }, create: { siteId, coolifyUuid: dep, status: "QUEUED", startedAt: new Date() }, update: {} });
  ctx.audit = { targetType: "site", targetId: siteId, after: { deployment: dep } };
  return { deployment: dep };
});

/** Variables d'environnement en clair : step-up + journal. */
export const revealSiteEnv = defineAction({ name: "site.env.reveal", schema: z.object({ siteId: idSchema }), stepUp: true }, async ({ siteId }, ctx) => {
  const { uuid } = await appOf(siteId);
  ctx.audit = { targetType: "site", targetId: siteId };
  const envs = await (await coolify("WRITE")).listEnvs(uuid);
  return envs.filter((e) => !e.is_preview).map((e) => ({ key: e.key, value: e.value ?? "" }));
});

export const updateSiteEnv = defineAction({ name: "site.env.update", schema: z.object({ siteId: idSchema, key: envKey, value: z.string().max(10_000) }), stepUp: true }, async ({ siteId, key, value }, ctx) => {
  const { uuid } = await appOf(siteId);
  const c = await coolify("WRITE");
  const exists = (await c.listEnvs(uuid)).some((e) => e.key === key && !e.is_preview);
  await c.upsertEnv(uuid, key, value, exists);
  ctx.audit = { targetType: "site", targetId: siteId, after: { key, created: !exists } };
  return { key };
});

export const listCoolifyApps = defineAction({ name: "coolify.apps", schema: z.object({}), audit: false }, async () => {
  const [apps, linked] = await Promise.all([(await coolify("WRITE")).listApplications(), db.site.findMany({ select: { coolifyAppUuid: true } })]);
  const used = new Set(linked.map((l) => l.coolifyAppUuid));
  return apps.filter((a) => !used.has(a.uuid)).map((a) => ({ uuid: a.uuid, name: a.name, fqdn: a.fqdn ?? null }));
});

export const updateSiteMonitoring = defineAction({ name: "site.monitoring", schema: siteMonitoringSchema.extend({ siteId: idSchema }) }, async ({ siteId, ...m }, ctx) => {
  const before = await db.site.findUniqueOrThrow({ where: { id: siteId }, select: { keyword: true, expectedIpv4: true, expectedIpv6: true, hasContactForm: true } });
  const data = { keyword: m.keyword ?? null, expectedIpv4: m.expectedIpv4 ?? null, expectedIpv6: m.expectedIpv6 ?? null, hasContactForm: m.hasContactForm };
  await db.site.update({ where: { id: siteId }, data });
  ctx.audit = { targetType: "site", targetId: siteId, before, after: data };
  return { siteId };
});

export const toggleCheck = defineAction({ name: "check.toggle", schema: z.object({ checkId: idSchema, enabled: z.boolean() }), stepUp: true }, async ({ checkId, enabled }, ctx) => {
  const c = await db.check.update({ where: { id: checkId }, data: { enabled } });
  ctx.audit = { targetType: "site", targetId: c.siteId, after: { check: c.type, enabled } };
  return { ok: true };
});
