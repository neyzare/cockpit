import { backupStatus, diskStatus, ramStatus } from "@cockpit/core";
import { loadCredential, loadThresholds } from "@cockpit/db";
import { createCoolifyClient, createHetznerClient, createOvhClient, mapDeploymentStatus, scrapeNodeExporter } from "@cockpit/integrations";
import { markSync, type Deps } from "../deps.ts";
import { serverIncident } from "../incidents.ts";

// Le worker n'utilise QUE les identifiants READ (la RLS Postgres l'impose) et force le dry-run :
// même avec un jeton mal configuré, aucune écriture ne peut partir d'ici.
const readOnly = { dryRun: true };

async function guarded(deps: Deps, provider: string, fn: () => Promise<void>) {
  try {
    await fn();
    await markSync(deps, provider, { ok: true });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    deps.log.warn({ provider, error }, "synchro en échec (données en cache conservées)");
    await markSync(deps, provider, { ok: false, error });
  }
}

export function syncOvhDomains(deps: Deps) {
  return guarded(deps, "ovh", async () => {
    const creds = await loadCredential(deps.db, "ovh", "READ");
    if (!creds) throw new Error("identifiants OVH (lecture) non configurés");
    const ovh = createOvhClient({ ...readOnly, credentials: creds });
    const [names, renew] = await Promise.all([ovh.listDomains(), ovh.renewPrices().catch(() => new Map<string, number>())]);
    for (const name of names) {
      const d = await ovh.getDomain(name);
      const tld = name.slice(name.indexOf(".") + 1);
      const data = { registrar: "OVH" as const, ownerContactId: d.ownerContactId, expiresAt: d.expiresAt, autoRenew: d.autoRenew, dnssec: d.dnssec, transferLock: d.transferLock, lastSyncAt: deps.now(), ...(renew.get(tld) ? { renewPriceCents: renew.get(tld) } : {}) };
      const row = await deps.db.domain.upsert({ where: { name }, create: { name, ...data }, update: data });
      const records = await ovh.listRecords(name);
      await deps.db.$transaction([
        deps.db.dnsRecord.deleteMany({ where: { domainId: row.id } }),
        deps.db.dnsRecord.createMany({
          data: records.filter((r) => ["A", "AAAA", "CNAME", "MX", "TXT", "CAA", "NS", "SRV"].includes(r.type))
            .map((r) => ({ domainId: row.id, externalId: r.externalId, subdomain: r.subdomain, type: r.type as "A", target: r.target, ttl: r.ttl })),
        }),
      ]);
    }
  });
}

export function syncHetznerServers(deps: Deps) {
  return guarded(deps, "hetzner", async () => {
    const creds = await loadCredential(deps.db, "hetzner", "READ");
    if (!creds) throw new Error("jeton Hetzner (lecture) non configuré");
    const hz = createHetznerClient({ ...readOnly, token: creds.token });
    for (const s of await hz.listServers()) {
      const images = await hz.lastImages(s.externalId).catch(() => ({ lastBackupAt: null, lastSnapshotAt: null }));
      const data = { name: s.name, status: s.status, ipv4: s.ipv4, ipv6: s.ipv6, serverType: s.serverType, location: s.location, monthlyCostCents: s.monthlyCostCents, backupsEnabled: s.backupsEnabled, ...images, lastSyncAt: deps.now() };
      await deps.db.server.upsert({ where: { provider_externalId: { provider: "hetzner", externalId: s.externalId } }, create: { provider: "hetzner", externalId: s.externalId, ...data }, update: data });
    }
  });
}

export function syncCoolifyApps(deps: Deps) {
  return guarded(deps, "coolify", async () => {
    const creds = await loadCredential(deps.db, "coolify", "READ");
    if (!creds) throw new Error("jeton Coolify (lecture) non configuré");
    const c = createCoolifyClient({ ...readOnly, baseUrl: creds.baseUrl, token: creds.token });
    for (const s of await c.listServers()) {
      if (s.ip) await deps.db.server.updateMany({ where: { ipv4: s.ip, coolifyServerUuid: null }, data: { coolifyServerUuid: s.uuid } });
    }
    const sites = await deps.db.site.findMany({ where: { coolifyAppUuid: { not: null } }, select: { id: true, coolifyAppUuid: true } });
    for (const site of sites) {
      if (!site.coolifyAppUuid) continue;
      for (const d of await c.listDeployments(site.coolifyAppUuid)) {
        const status = mapDeploymentStatus(d.status);
        const data = {
          status, commitSha: d.commit ?? null,
          startedAt: d.created_at ? new Date(d.created_at) : null,
          finishedAt: (status === "FINISHED" || status === "FAILED" || status === "CANCELLED") && d.updated_at ? new Date(d.updated_at) : null,
        };
        await deps.db.deployment.upsert({ where: { coolifyUuid: d.deployment_uuid }, create: { siteId: site.id, coolifyUuid: d.deployment_uuid, ...data }, update: data });
      }
    }
  });
}

/** CPU (Hetzner) + RAM / disque (node_exporter sur le tailnet), alertes disque, RAM soutenue et serveur arrêté (seuils réglables). */
export async function checkServerResources(deps: Deps) {
  const creds = await loadCredential(deps.db, "hetzner", "READ");
  const hz = creds ? createHetznerClient({ ...readOnly, token: creds.token }) : null;
  const t = await loadThresholds(deps.db);
  for (const s of await deps.db.server.findMany()) {
    const cpuPct = hz ? await hz.cpuPercent(s.externalId, deps.now()).catch(() => null) : null;
    const node = s.metricsUrl ? await scrapeNodeExporter(s.metricsUrl).catch(() => null) : null;
    await deps.db.serverMetric.create({ data: { serverId: s.id, cpuPct, ramPct: node?.ramPct ?? null, diskPct: node?.diskPct ?? null, measuredAt: deps.now() } });
    await serverIncident(deps, s.id, "server_down", s.status === "running" ? "OK" : "CRIT", `Serveur ${s.name} : état « ${s.status} »`);
    if (s.metricsUrl) await serverIncident(deps, s.id, "metrics_unreachable", node ? "OK" : "WARN", `Serveur ${s.name} : node_exporter injoignable`);
    if (node?.diskPct != null) await serverIncident(deps, s.id, "disk", diskStatus(node.diskPct, t), `Serveur ${s.name} : disque à ${node.diskPct} %`);
    const recent = await deps.db.serverMetric.findMany({ where: { serverId: s.id, ramPct: { not: null }, measuredAt: { gte: new Date(deps.now().getTime() - t.ramWindowMinutes * 60_000) } }, select: { ramPct: true, measuredAt: true } });
    const ram = ramStatus(recent.flatMap((r) => (r.ramPct === null ? [] : [{ pct: r.ramPct, at: r.measuredAt }])), deps.now(), t);
    if (ram !== "UNKNOWN") await serverIncident(deps, s.id, "ram", ram, `Serveur ${s.name} : RAM > ${t.ramWarnPct} % depuis ${t.ramWindowMinutes} min`);
  }
}

export async function checkBackups(deps: Deps) {
  const t = await loadThresholds(deps.db);
  for (const s of await deps.db.server.findMany({ where: { role: { in: ["CLIENTS", "COCKPIT"] } } })) {
    const status = s.backupsEnabled ? backupStatus(s.lastBackupAt, deps.now(), t) : "WARN";
    await serverIncident(deps, s.id, "backup", status, `Serveur ${s.name} : ${s.backupsEnabled ? `dernière sauvegarde de plus de ${t.backupMaxHours} h` : "sauvegardes désactivées"}`);
  }
}
