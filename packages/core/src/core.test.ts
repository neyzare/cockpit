import { describe, expect, it } from "vitest";
import {
  assertMonitorableUrl, backupStatus, checkSpendLimit, clientSchema, compareSemver, diffZone, diskStatus,
  domainExpiryStatus, emailTemplate, emailTemplateOps, evaluateEmailDns, gradeSecurityHeaders, inWindow,
  isForbiddenIp, lighthouseStatus, monthlyMargin, notificationDue, parseNextVersion, pointToServerOps, ramStatus,
  providerSecretSchemas, recordSchema, redact, startOfMonthInZone, threeYearCostCents, tlsStatus, transition, worst, zoneHash,
  type DnsRecord,
} from "./index.ts";

describe("SSRF", () => {
  it.each(["10.1.2.3", "127.0.0.1", "169.254.169.254", "192.168.1.1", "172.16.5.4", "100.100.1.1", "0.0.0.0",
    "::1", "fe80::1", "fd00:ec2::254", "::ffff:127.0.0.1", "::ffff:7f00:1", "2002:7f00:1::1", "2001:0:4136:e378::1", "64:ff9b:1::a00:1", "not-an-ip"])("refuse %s", (ip) => {
    expect(isForbiddenIp(ip)).toBe(true);
  });
  it.each(["1.1.1.1", "5.75.130.10", "2a01:4f8::1"])("accepte %s", (ip) => expect(isForbiddenIp(ip)).toBe(false));
  it("n'accepte que https, sans identifiants, port 443, hôte public", () => {
    expect(assertMonitorableUrl("https://resto.fr/").hostname).toBe("resto.fr");
    for (const bad of ["http://resto.fr", "https://u:p@resto.fr", "https://resto.fr:8443", "https://127.0.0.1",
      "https://[::1]/", "https://localhost", "https://cockpit.tail1234.ts.net"]) {
      expect(() => assertMonitorableUrl(bad), bad).toThrow();
    }
  });
});

describe("identifiants fournisseurs", () => {
  const coolify = (baseUrl: string) => providerSecretSchemas.coolify.safeParse({ baseUrl, token: "t" }).success;
  it("http:// seulement vers le tailnet", () => {
    expect(coolify("https://coolify.example.fr")).toBe(true);
    expect(coolify("http://100.101.1.2:8000")).toBe(true);
    expect(coolify("http://coolify.tail1234.ts.net")).toBe(true);
    expect(coolify("http://coolify.example.fr")).toBe(false);
    expect(coolify("http://10.0.0.5:8000")).toBe(false);
  });
});

describe("DNS", () => {
  const zone: DnsRecord[] = [
    { externalId: 1n, subdomain: "", type: "A", target: "1.2.3.4", ttl: 3600 },
    { externalId: 2n, subdomain: "", type: "A", target: "1.2.3.5", ttl: 3600 },
    { externalId: 3n, subdomain: "www", type: "CNAME", target: "old.host.", ttl: 3600 },
    { externalId: 4n, subdomain: "", type: "MX", target: "10 mx.old.", ttl: 3600 },
    { externalId: 5n, subdomain: "", type: "TXT", target: "v=spf1 include:old ~all", ttl: 3600 },
  ];

  it("valide strictement les valeurs", () => {
    expect(recordSchema.safeParse({ subdomain: "", type: "A", target: "999.1.1.1" }).success).toBe(false);
    expect(recordSchema.safeParse({ subdomain: "", type: "AAAA", target: "1.2.3.4" }).success).toBe(false);
    expect(recordSchema.safeParse({ subdomain: "", type: "CNAME", target: "x.fr." }).success).toBe(false);
    expect(recordSchema.safeParse({ subdomain: "bad label", type: "A", target: "1.2.3.4" }).success).toBe(false);
    expect(recordSchema.safeParse({ subdomain: "", type: "MX", target: "mx.fr." }).success).toBe(false);
    expect(recordSchema.safeParse({ subdomain: "", type: "TXT", target: "a".repeat(4001) }).success).toBe(false);
    expect(recordSchema.safeParse({ subdomain: "", type: "TXT", target: "ligne\nretour" }).success).toBe(false);
    expect(recordSchema.safeParse({ subdomain: "", type: "CAA", target: '0 issue "letsencrypt.org"' }).success).toBe(true);
    expect(recordSchema.safeParse({ subdomain: "_dmarc", type: "TXT", target: "v=DMARC1; p=none" }).success).toBe(true);
    expect(recordSchema.safeParse({ subdomain: "*", type: "A", target: "1.2.3.4" }).success).toBe(true);
  });

  it("l'empreinte de zone change si un enregistrement change, pas si l'ordre change", () => {
    const h = zoneHash(zone);
    expect(zoneHash([...zone].reverse())).toBe(h);
    expect(zoneHash([{ ...zone[0]!, target: "9.9.9.9" }, ...zone.slice(1)])).not.toBe(h);
  });

  it("« Pointer vers mon VPS » met à jour, dédoublonne et supprime le CNAME www", () => {
    const ops = pointToServerOps(zone, "5.6.7.8", "2a01:4f8::1");
    expect(ops).toContainEqual({ op: "update", externalId: "1", record: { subdomain: "", type: "A", target: "5.6.7.8", ttl: 3600 } });
    expect(ops).toContainEqual({ op: "delete", externalId: "2" });
    expect(ops).toContainEqual({ op: "delete", externalId: "3" });
    expect(ops.filter((o) => o.op === "create")).toHaveLength(3); // AAAA @, A www, AAAA www
    const diff = diffZone(zone, ops);
    expect(diff.some((d) => d.kind === "change" && d.after?.includes("5.6.7.8"))).toBe(true);
  });

  it("le diff refuse un enregistrement inconnu", () => {
    expect(() => diffZone(zone, [{ op: "delete", externalId: "99" }])).toThrow();
  });

  it("modèle email : remplace MX et SPF, un seul SPF", () => {
    const ops = emailTemplateOps(zone, emailTemplate("ZOHO", { dkimSelector: "zmail", dkimValue: "v=DKIM1; k=rsa; p=abc" }));
    expect(ops).toContainEqual({ op: "delete", externalId: "4" });
    expect(ops).toContainEqual({ op: "delete", externalId: "5" });
    const created = ops.flatMap((o) => (o.op === "create" ? [o.record] : []));
    expect(created.filter((r) => r.type === "TXT" && r.target.startsWith("v=spf1"))).toHaveLength(1);
    expect(created.some((r) => r.subdomain === "zmail._domainkey")).toBe(true);
    for (const p of ["OVH", "GOOGLE", "ZOHO"] as const) {
      for (const r of emailTemplate(p).records) expect(recordSchema.safeParse(r).success, `${p} ${r.target}`).toBe(true);
    }
  });

  it("santé email : SPF et DMARC requis si MX", () => {
    expect(evaluateEmailDns([], [], []).status).toBe("OK");
    expect(evaluateEmailDns(["10 mx"], ["v=spf1 ~all"], ["v=DMARC1; p=none"]).status).toBe("OK");
    expect(evaluateEmailDns(["10 mx"], [], []).problems).toEqual(["SPF absent", "DMARC absent"]);
    expect(evaluateEmailDns(["10 mx"], ["v=spf1 a", "v=spf1 b"], ["v=DMARC1"]).status).toBe("WARN");
  });
});

describe("seuils de santé", () => {
  it("TLS, domaine, Lighthouse, disque, sauvegardes", () => {
    expect([tlsStatus(30), tlsStatus(20), tlsStatus(6)]).toEqual(["OK", "WARN", "CRIT"]);
    expect([domainExpiryStatus(60, true), domainExpiryStatus(29, true), domainExpiryStatus(6, true), domainExpiryStatus(300, false)])
      .toEqual(["OK", "WARN", "CRIT", "CRIT"]);
    expect([lighthouseStatus(95), lighthouseStatus(80), lighthouseStatus(50)]).toEqual(["OK", "WARN", "CRIT"]);
    expect([diskStatus(50), diskStatus(85), diskStatus(97)]).toEqual(["OK", "WARN", "CRIT"]);
    const now = new Date("2026-12-18T12:00:00Z");
    expect(backupStatus(new Date("2026-12-17T12:00:00Z"), now)).toBe("OK");
    expect(backupStatus(new Date("2026-12-15T12:00:00Z"), now)).toBe("WARN");
    expect(backupStatus(null, now)).toBe("WARN");
  });

  it("RAM > 90 % pendant 10 min", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const at = (min: number) => new Date(now.getTime() - min * 60_000);
    expect(ramStatus([{ pct: 95, at: at(9) }, { pct: 92, at: at(1) }], now)).toBe("WARN");
    expect(ramStatus([{ pct: 95, at: at(9) }, { pct: 70, at: at(1) }], now)).toBe("OK");
    expect(ramStatus([{ pct: 95, at: at(1) }], now)).toBe("UNKNOWN");
  });

  it("note des en-têtes", () => {
    expect(gradeSecurityHeaders({}).grade).toBe("F");
    expect(gradeSecurityHeaders({
      "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
      "Strict-Transport-Security": "max-age=63072000",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=()",
    })).toEqual({ grade: "A", missing: [] });
  });

  it("pire statut", () => expect(worst(["OK", "WARN", "UNKNOWN"])).toBe("WARN"));
});

describe("incidents", () => {
  const ok = { status: "OK" as const, consecutiveFailures: 0 };
  it("HTTP : rouge seulement après 2 échecs consécutifs", () => {
    const t1 = transition("HTTP", ok, "CRIT");
    expect(t1).toMatchObject({ open: false, next: { status: "OK", consecutiveFailures: 1 } });
    const t2 = transition("HTTP", t1.next, "CRIT");
    expect(t2).toMatchObject({ open: true, next: { status: "CRIT" } });
    const t3 = transition("HTTP", t2.next, "CRIT");
    expect(t3.open).toBe(false);
    expect(transition("HTTP", t3.next, "OK")).toMatchObject({ resolve: true, next: ok });
  });
  it("TLS : un seul essai suffit, et WARN -> CRIT rouvre un incident plus grave", () => {
    const w = transition("TLS", ok, "WARN");
    expect(w.open).toBe(true);
    expect(transition("TLS", w.next, "CRIT")).toMatchObject({ open: true, resolve: true });
  });
  it("fenêtre de maintenance : pas d'incident", () => {
    expect(transition("TLS", ok, "CRIT", true).open).toBe(false);
    const now = new Date("2026-12-18T12:00:00Z");
    expect(inWindow([{ startsAt: new Date("2026-12-18T11:00:00Z"), endsAt: new Date("2026-12-18T13:00:00Z") }], now)).toBe(true);
  });
  it("UNKNOWN ne change rien", () => {
    expect(transition("DNS", ok, "UNKNOWN")).toEqual({ next: ok, open: false, resolve: false });
  });
  it("une alerte + un rappel après 1 h, rien pour les avertissements", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const base = { severity: "CRITICAL" as const, notifiedAt: null, remindedAt: null, acknowledgedAt: null, resolvedAt: null };
    expect(notificationDue(base, now)).toBe("alert");
    expect(notificationDue({ ...base, notifiedAt: new Date("2026-12-18T11:30:00Z") }, now)).toBeNull();
    expect(notificationDue({ ...base, notifiedAt: new Date("2026-12-18T10:59:00Z") }, now)).toBe("reminder");
    expect(notificationDue({ ...base, notifiedAt: new Date("2026-12-18T10:00:00Z"), remindedAt: now }, now)).toBeNull();
    expect(notificationDue({ ...base, acknowledgedAt: now }, now)).toBeNull();
    expect(notificationDue({ ...base, severity: "WARNING" }, now)).toBeNull();
  });
});

describe("argent", () => {
  it("coût 3 ans et marge", () => {
    expect(threeYearCostCents(299, 1199)).toBe(2697);
    expect(monthlyMargin({ monthlyPriceCents: 4900, sites: [{ serverMonthlyCostCents: 1200, sitesOnServer: 4 }], domainsRenewCents: [1200] }))
      .toEqual({ revenue: 4900, cost: 400, margin: 4500 });
  });
  it("plafond de dépense", () => {
    expect(checkSpendLimit(9000, 1500, 10000)).toEqual({ allowed: false, remainingCents: 1000 });
    expect(checkSpendLimit(0, 1500, 10000).allowed).toBe(true);
  });
  it("début du mois à Paris (heure d'hiver et d'été)", () => {
    expect(startOfMonthInZone(new Date("2026-12-18T12:00:00Z")).toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(startOfMonthInZone(new Date("2026-07-01T00:30:00Z")).toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(startOfMonthInZone(new Date("2026-06-30T22:30:00Z")).toISOString()).toBe("2026-06-30T22:00:00.000Z");
  });
});

describe("divers", () => {
  it("masque les secrets en profondeur", () => {
    expect(redact({ name: "x", apiKey: "k", nested: { accessToken: "t", ok: 1 }, list: [{ password: "p" }], statusCode: 200 }))
      .toEqual({ name: "x", apiKey: "[masqué]", nested: { accessToken: "[masqué]", ok: 1 }, list: [{ password: "[masqué]" }], statusCode: 200 });
  });
  it("lit la version de next", () => {
    expect(parseNextVersion("importers:\n  .:\n    dependencies:\n      next:\n        specifier: ^16.5.0\n        version: 16.5.3(react@19.3.1)\n")).toBe("16.5.3");
    expect(parseNextVersion('{"packages":{"node_modules/next": {\n "version": "15.4.2",')).toBe("15.4.2");
    expect(parseNextVersion('{"dependencies":{"next":"^16.1.0"}}')).toBe("16.1.0");
    expect(compareSemver("16.5.3", "16.10.0")).toBe(-1);
  });
  it("schéma client", () => {
    expect(clientSchema.safeParse({ legalName: "Chez Paul", siren: "12345678", contactFirstName: "P", contactLastName: "D", contactEmail: "p@x.fr", addressLine: "1 rue", postalCode: "75001", city: "Paris" }).success).toBe(false);
    const ok = clientSchema.parse({ legalName: "Chez Paul", siren: "", contactFirstName: "P", contactLastName: "D", contactEmail: "p@x.fr", addressLine: "1 rue", postalCode: "75001", city: "Paris" });
    expect(ok.siren).toBeUndefined();
    expect(ok.country).toBe("FR");
  });
});

describe("seuils réglables", () => {
  it("applique des seuils personnalisés et retombe sur les défauts si invalides", async () => {
    const { DEFAULT_THRESHOLDS, parseThresholds, tlsStatus, diskStatus, transition } = await import("./health.ts");
    const t = parseThresholds({ tlsWarnDays: 40, tlsCritDays: 10, diskWarnPct: 60, confirmations: 3 });
    expect([tlsStatus(30, t), tlsStatus(9, t), tlsStatus(30)]).toEqual(["WARN", "CRIT", "OK"]);
    expect(diskStatus(70, t)).toBe("WARN");
    const ok = { status: "OK" as const, consecutiveFailures: 0 };
    const a = transition("HTTP", ok, "CRIT", false, t);
    const b = transition("HTTP", a.next, "CRIT", false, t);
    expect(b.open).toBe(false);
    expect(transition("HTTP", b.next, "CRIT", false, t).open).toBe(true);
    expect(parseThresholds({ tlsWarnDays: 5, tlsCritDays: 10 })).toEqual(DEFAULT_THRESHOLDS); // incohérent
    expect(parseThresholds(null)).toEqual(DEFAULT_THRESHOLDS);
  });
});

describe("scrubErrorEvent", () => {
  it("supprime cookies, corps, email et masque les en-têtes sensibles", async () => {
    const { scrubErrorEvent } = await import("./redact.ts");
    const e = scrubErrorEvent({
      request: { cookies: { s: "x" }, data: "password=1", headers: { cookie: "s=x", authorization: "Bearer t", "user-agent": "ua" } },
      user: { id: "u1", email: "a@b.fr", ip_address: "1.2.3.4" },
      extra: { token: "t", ok: 1 },
    });
    expect(e.request).toEqual({ headers: { cookie: "[masqué]", authorization: "[masqué]", "user-agent": "ua" } });
    expect(e.user).toEqual({ id: "u1" });
    expect(e.extra).toEqual({ token: "[masqué]", ok: 1 });
  });
});
