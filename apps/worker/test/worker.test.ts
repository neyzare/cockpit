import { afterAll, beforeEach, describe, expect, it } from "vitest";
import pino from "pino";
import { createPrisma } from "@cockpit/db";
import type { ProbeResult } from "@cockpit/integrations";
import { runCheck, type CheckEnv } from "../src/checks/run.ts";
import type { Deps } from "../src/deps.ts";
import { aggregateAndPurge } from "../src/jobs/housekeeping.ts";
import { enqueueDueChecks } from "../src/scheduler.ts";

const db = createPrisma(process.env.DATABASE_URL);
let clock = new Date("2026-12-01T10:00:00Z");
const deps: Deps = { db, log: pino({ level: "silent" }), now: () => clock };
afterAll(() => db.$disconnect());

let probeResult: ProbeResult | Error;
const env: CheckEnv = {
  probe: async () => { if (probeResult instanceof Error) throw probeResult; return probeResult; },
  resolver: { resolve4: async () => ["203.0.113.10"], resolve6: async () => [], resolveMx: async () => [], resolveTxt: async () => [] } as unknown as CheckEnv["resolver"],
  sleep: async () => {},
};
const ok = (body = "<html>Réserver une table</html>"): ProbeResult => ({ url: "https://resto.example/", status: 200, headers: {}, body, latencyMs: 120, redirects: [] });

async function seed() {
  await db.$executeRaw`TRUNCATE "Client", "Domain", "Server", "Site", "Check", "CheckResult", "CheckAggregate", "Incident", "MaintenanceWindow" CASCADE`;
  const client = await db.client.create({ data: { legalName: "Resto SARL", contactFirstName: "A", contactLastName: "B", contactEmail: "a@resto.example", addressLine: "1 rue", postalCode: "75001", city: "Paris" } });
  const domain = await db.domain.create({ data: { name: "resto.example", registrar: "OVH", expiresAt: new Date("2027-06-01"), autoRenew: true } });
  const server = await db.server.create({ data: { provider: "hetzner", externalId: "1", name: "clients-1", serverType: "cx22", location: "fsn1", status: "running", role: "CLIENTS" } });
  const site = await db.site.create({ data: { name: "Resto", clientId: client.id, domainId: domain.id, serverId: server.id, keyword: "Réserver", expectedIpv4: "203.0.113.10" } });
  const check = (type: "HTTP" | "KEYWORD" | "DNS") => db.check.create({ data: { siteId: site.id, type, intervalSeconds: 60 } });
  return { site, http: await check("HTTP"), keyword: await check("KEYWORD"), dns: await check("DNS") };
}

describe("checks -> incidents", () => {
  let s: Awaited<ReturnType<typeof seed>>;
  beforeEach(async () => { s = await seed(); clock = new Date("2026-12-01T10:00:00Z"); });

  it("HTTP : un échec confirmé (2 de suite) ouvre UN incident critique, le retour au vert le ferme", async () => {
    probeResult = new Error("ECONNREFUSED");
    await runCheck(deps, env, s.http.id);
    expect(await db.incident.count()).toBe(0); // 1er échec : pas encore confirmé
    await runCheck(deps, env, s.http.id);
    await runCheck(deps, env, s.http.id); // 3e : pas de doublon
    const open = await db.incident.findMany({ where: { resolvedAt: null } });
    expect(open).toHaveLength(1);
    expect(open[0]!.severity).toBe("CRITICAL");
    expect((await db.site.findUniqueOrThrow({ where: { id: s.site.id } })).status).toBe("CRIT");

    probeResult = ok();
    await runCheck(deps, env, s.http.id);
    expect(await db.incident.count({ where: { resolvedAt: null } })).toBe(0);
    expect(await db.checkResult.count({ where: { checkId: s.http.id } })).toBe(4);
  });

  it("KEYWORD : mot-clé absent -> CRIT après confirmation", async () => {
    probeResult = ok("<html>Page par défaut</html>");
    await runCheck(deps, env, s.keyword.id);
    await runCheck(deps, env, s.keyword.id);
    const c = await db.check.findUniqueOrThrow({ where: { id: s.keyword.id } });
    expect(c.status).toBe("CRIT");
    expect(c.lastMessage).toContain("Réserver");
  });

  it("aucun incident pendant une fenêtre de maintenance", async () => {
    await db.maintenanceWindow.create({ data: { siteId: s.site.id, startsAt: new Date("2026-12-01T09:00:00Z"), endsAt: new Date("2026-12-01T12:00:00Z"), reason: "migration" } });
    probeResult = new Error("down");
    await runCheck(deps, env, s.http.id);
    await runCheck(deps, env, s.http.id);
    expect(await db.incident.count()).toBe(0);
  });

  it("DNS : IP attendue -> OK ; exception interne -> UNKNOWN sans incident", async () => {
    await runCheck(deps, env, s.dns.id);
    expect((await db.check.findUniqueOrThrow({ where: { id: s.dns.id } })).status).toBe("OK");
    const broken: CheckEnv = { ...env, resolver: { ...env.resolver, resolve4: async () => { throw new Error("boom"); } } as unknown as CheckEnv["resolver"] };
    await db.site.update({ where: { id: s.site.id }, data: { expectedIpv4: null } });
    await runCheck(deps, broken, s.dns.id);
    expect(await db.incident.count()).toBe(0);
  });
});

describe("planification et entretien", () => {
  beforeEach(async () => { await seed(); });

  it("n'enfile que les checks arrivés à échéance", async () => {
    const sent: string[] = [];
    const boss = { send: async (name: string) => { sent.push(name); return "id"; } };
    expect(await enqueueDueChecks(deps, boss as never)).toBe(3);
    await db.check.updateMany({ data: { lastRunAt: clock } });
    expect(await enqueueDueChecks(deps, boss as never)).toBe(0);
    expect(sent).toContain("check/http");
  });

  it("agrège par heure / jour puis purge les résultats bruts de plus de 30 jours", async () => {
    const check = await db.check.findFirstOrThrow({ where: { type: "HTTP" } });
    const now = new Date();
    const old = new Date(now.getTime() - 40 * 86_400_000);
    const recent = new Date(now.getTime() - 26 * 3600_000);
    await db.checkResult.createMany({ data: [
      { checkId: check.id, siteId: check.siteId, status: "OK", latencyMs: 100, checkedAt: recent },
      { checkId: check.id, siteId: check.siteId, status: "CRIT", latencyMs: 300, checkedAt: new Date(recent.getTime() + 60_000) },
      { checkId: check.id, siteId: check.siteId, status: "OK", latencyMs: 100, checkedAt: old },
    ] });
    const r = await aggregateAndPurge({ ...deps, now: () => now });
    expect(r.purgedResults).toBe(1);
    const day = await db.checkAggregate.findFirstOrThrow({ where: { checkId: check.id, period: "DAY" } });
    expect([day.okCount, day.totalCount, day.avgLatencyMs]).toEqual([1, 2, 200]);
    await aggregateAndPurge({ ...deps, now: () => now }); // idempotent
    expect(await db.checkAggregate.count({ where: { period: "DAY" } })).toBe(1);
  });
});
