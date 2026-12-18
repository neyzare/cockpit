import * as Sentry from "@sentry/node";
import { PgBoss } from "pg-boss";
import type { CheckKind } from "@cockpit/core";
import { defaultCheckEnv, runCheck, type CheckEnv } from "./checks/run.ts";
import type { Deps } from "./deps.ts";
import { dispatchAlerts, heartbeat, sendDigest } from "./jobs/alerts.ts";
import { aggregateAndPurge, prepareMonthlyReports } from "./jobs/housekeeping.ts";
import { checkBackups, checkServerResources, syncCoolifyApps, syncHetznerServers, syncOvhDomains } from "./jobs/sync.ts";

const TZ = "Europe/Paris";

/** Concurrence par type de check (Lighthouse est lent et soumis à quota). */
const CHECK_CONCURRENCY: Record<CheckKind, number> = {
  HTTP: 10, KEYWORD: 5, TLS: 5, DNS: 5, DOMAIN_EXPIRY: 2, SECURITY_HEADERS: 3, LIGHTHOUSE: 1, REDIRECTS: 3, LEGAL_NOTICE: 2, EMAIL_DNS: 3, NEXT_VERSION: 1,
};

/** Jobs planifiés : nom -> [cron, fonction]. */
export const SCHEDULES = {
  "sync/ovh-domains": ["0 * * * *", syncOvhDomains],
  "sync/coolify-apps": ["*/15 * * * *", syncCoolifyApps],
  "sync/hetzner-servers": ["*/15 * * * *", syncHetznerServers],
  "check/server-resources": ["*/5 * * * *", checkServerResources],
  "check/backups": ["15 */6 * * *", checkBackups],
  "alerts/dispatch": ["* * * * *", dispatchAlerts],
  "digest/daily": ["0 8 * * *", sendDigest],
  "report/monthly": ["0 6 1 * *", prepareMonthlyReports],
  "purge/check-results": ["30 3 * * *", aggregateAndPurge],
  heartbeat: ["* * * * *", heartbeat],
  "check/tick": ["* * * * *", null],
} as const satisfies Record<string, readonly [string, ((d: Deps) => Promise<unknown>) | null]>;

/** Enfile les checks arrivés à échéance ; la politique "stately" + singletonKey empêche deux exécutions simultanées. */
export async function enqueueDueChecks(deps: Deps, boss: Pick<PgBoss, "send">) {
  const now = deps.now().getTime();
  const checks = await deps.db.check.findMany({ where: { enabled: true }, select: { id: true, type: true, lastRunAt: true, intervalSeconds: true } });
  let n = 0;
  for (const c of checks) {
    if (c.lastRunAt && c.lastRunAt.getTime() + c.intervalSeconds * 1000 - 5000 > now) continue;
    await boss.send(`check/${c.type.toLowerCase()}`, { checkId: c.id }, { singletonKey: c.id, retryLimit: 0, expireInSeconds: 300 });
    n++;
  }
  return n;
}

export async function startScheduler(deps: Deps, connectionString: string, env: CheckEnv = defaultCheckEnv()) {
  const boss = new PgBoss({ connectionString, schema: "pgboss", createSchema: false }) // schéma créé par le propriétaire (docker/postgres/init.sh);
  boss.on("error", (e) => {
    deps.log.error({ err: e instanceof Error ? e.message : String(e) }, "pg-boss");
    Sentry.captureException(e, { tags: { component: "pg-boss" } });
  });
  await boss.start();

  for (const [name, [cron, fn]] of Object.entries(SCHEDULES)) {
    await boss.createQueue(name, { policy: "singleton" }); // jamais deux synchros en parallèle
    await boss.schedule(name, cron, {}, { tz: TZ });
    await boss.work(name, { localConcurrency: 1 }, async () => {
      const started = Date.now();
      try {
        if (name === "check/tick") await enqueueDueChecks(deps, boss);
        else await (fn as (d: Deps) => Promise<unknown>)(deps);
      } catch (e) {
        deps.log.error({ job: name, err: e instanceof Error ? e.message : String(e) }, "job en échec");
        Sentry.captureException(e, { tags: { job: name } }); // no-op sans SENTRY_DSN
        throw e; // pg-boss garde l'échec et réessaie
      }
      deps.log.debug({ job: name, ms: Date.now() - started }, "job terminé");
    });
  }

  for (const [type, concurrency] of Object.entries(CHECK_CONCURRENCY)) {
    const queue = `check/${type.toLowerCase()}`;
    await boss.createQueue(queue, { policy: "stately" });
    await boss.work<{ checkId: string }>(queue, { localConcurrency: concurrency, batchSize: 1 }, async ([job]) => {
      if (job) await runCheck(deps, env, job.data.checkId);
    });
  }
  deps.log.info("planificateur démarré");
  return boss;
}
