import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CircuitBreaker, HttpClient, IntegrationError, createCoolifyClient, createTelegram, createGithubClient, createHetznerClient,
  createOvhClient, createPageSpeedClient, createRdapClient, createWebhook, mapDeploymentStatus, parseNodeExporter,
  sign, verify,
} from "../src/index.ts";
import { z } from "zod";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
const sleep = () => Promise.resolve();

describe("HttpClient", () => {
  const client = () => new HttpClient({ provider: "t", baseUrl: "https://api.test/", sleep, timeoutMs: 200 });
  const schema = z.object({ ok: z.boolean() });

  it("valide la réponse", async () => {
    server.use(http.get("https://api.test/x", () => HttpResponse.json({ ok: true })));
    await expect(client().request("x", { schema })).resolves.toEqual({ ok: true });
  });

  it("n'expose ni le jeton du chemin de base ni la query dans l'erreur", async () => {
    server.use(http.post("https://api.telegram.org/botSECRET123:abc/sendMessage", () => new HttpResponse(null, { status: 401 })));
    const e = await createTelegram({ botToken: "SECRET123:abc", chatId: "1", sleep }).send({ title: "t", body: "b", severity: "INFO" }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(IntegrationError);
    expect((e as Error).message).not.toContain("SECRET123");
    server.use(http.get("https://api.test/y", () => new HttpResponse(null, { status: 403 })));
    const e2 = await client().request("y?key=CLE", { schema }).catch((x: unknown) => x);
    expect((e2 as Error).message).not.toContain("CLE");
  });

  it("refuse une réponse invalide", async () => {
    server.use(http.get("https://api.test/x", () => HttpResponse.json({ ok: "oui" })));
    await expect(client().request("x", { schema })).rejects.toMatchObject({ kind: "invalid_response" });
  });

  it("ne réessaie pas un 4xx", async () => {
    const hit = vi.fn();
    server.use(http.get("https://api.test/x", () => { hit(); return new HttpResponse(null, { status: 403 }); }));
    await expect(client().request("x", { schema })).rejects.toMatchObject({ kind: "http", status: 403 });
    expect(hit).toHaveBeenCalledTimes(1);
  });

  it("réessaie un 5xx sur GET puis réussit", async () => {
    let n = 0;
    server.use(http.get("https://api.test/x", () => (++n < 3 ? new HttpResponse(null, { status: 503 }) : HttpResponse.json({ ok: true }))));
    await expect(client().request("x", { schema })).resolves.toEqual({ ok: true });
    expect(n).toBe(3);
  });

  it("ne réessaie jamais un POST non idempotent", async () => {
    let n = 0;
    server.use(http.post("https://api.test/x", () => { n++; return new HttpResponse(null, { status: 503 }); }));
    await expect(client().request("x", { method: "POST", schema })).rejects.toBeInstanceOf(IntegrationError);
    expect(n).toBe(1);
  });

  it("délai dépassé", async () => {
    server.use(http.get("https://api.test/x", async () => { await new Promise((r) => setTimeout(r, 1000)); return HttpResponse.json({ ok: true }); }));
    await expect(new HttpClient({ provider: "t", baseUrl: "https://api.test/", sleep, timeoutMs: 50, retries: 0 }).request("x", { schema }))
      .rejects.toMatchObject({ kind: "timeout" });
  });

  it("ouvre le disjoncteur après 5 échecs", async () => {
    server.use(http.get("https://api.test/x", () => new HttpResponse(null, { status: 500 })));
    const c = new HttpClient({ provider: "t", baseUrl: "https://api.test/", sleep, retries: 0 });
    for (let i = 0; i < 5; i++) await c.request("x", { schema }).catch(() => undefined);
    await expect(c.request("x", { schema })).rejects.toMatchObject({ kind: "circuit_open" });
  });

  it("disjoncteur : semi-ouvert après le délai", () => {
    let t = 0;
    const b = new CircuitBreaker(2, 1000, () => t);
    b.failure(); b.failure();
    expect(b.state).toBe("open");
    t = 1500;
    expect(b.state).toBe("half-open");
    b.success();
    expect(b.state).toBe("closed");
  });
});

describe("OVH", () => {
  const api = "https://eu.api.ovh.com/1.0";
  const tokenHandler = http.post("https://www.ovh.com/auth/oauth2/token", async ({ request }) => {
    const form = new URLSearchParams(await request.text());
    if (form.get("grant_type") !== "client_credentials" || form.get("client_secret") !== "sec") return new HttpResponse(null, { status: 401 });
    return HttpResponse.json({ access_token: "tok", expires_in: 3600 });
  });
  const ovh = (dryRun = false) => createOvhClient({ credentials: { clientId: "id", clientSecret: "sec" }, dryRun, sleep });

  it("obtient un jeton OAuth2 et lit un domaine", async () => {
    let auth = "";
    server.use(
      tokenHandler,
      http.get(`${api}/domain/resto.fr`, ({ request }) => { auth = request.headers.get("authorization") ?? ""; return HttpResponse.json({ domain: "resto.fr", transferLockStatus: "locked", whoisOwner: "123" }); }),
      http.get(`${api}/domain/resto.fr/serviceInfos`, () => HttpResponse.json({ expiration: "2027-03-01", renew: { automatic: true, deleteAtExpiration: false } })),
      http.get(`${api}/domain/zone/resto.fr/dnssec`, () => HttpResponse.json({ status: "disabled" })),
    );
    const d = await ovh().getDomain("resto.fr");
    expect(auth).toBe("Bearer tok");
    expect(d).toEqual({ name: "resto.fr", ownerContactId: "123", transferLock: true, expiresAt: new Date("2027-03-01"), autoRenew: true, dnssec: false });
  });

  it("liste les enregistrements DNS", async () => {
    server.use(
      tokenHandler,
      http.get(`${api}/domain/zone/resto.fr/record`, () => HttpResponse.json([1, 2])),
      http.get(`${api}/domain/zone/resto.fr/record/:id`, ({ params }) => HttpResponse.json({ id: Number(params.id), fieldType: "A", subDomain: "", target: `1.1.1.${String(params.id)}`, ttl: 0 })),
    );
    const r = await ovh().listRecords("resto.fr");
    expect(r.map((x) => x.target)).toEqual(["1.1.1.1", "1.1.1.2"]);
    expect(r[0]!.externalId).toBe(1n);
  });

  it("dry-run : aucune écriture ne part", async () => {
    const log = vi.fn();
    const c = createOvhClient({ credentials: { clientId: "id", clientSecret: "sec" }, dryRun: true, log, sleep });
    await c.createRecord("resto.fr", { subdomain: "", type: "A", target: "1.2.3.4", ttl: null });
    await expect(c.checkout("cart")).resolves.toEqual({ orderId: "dry-run", totalCents: 0 });
    expect(log).toHaveBeenCalledTimes(2); // onUnhandledRequest: "error" garantit qu'aucune requête n'est partie
  });

  it("panier : disponibilité, aperçu et validation", async () => {
    server.use(
      tokenHandler,
      http.post(`${api}/order/cart`, () => HttpResponse.json({ cartId: "c1" })),
      http.post(`${api}/order/cart/c1/assign`, () => HttpResponse.json(null)),
      http.get(`${api}/order/cart/c1/domain`, () => HttpResponse.json([{ action: "create", orderable: true, pricingMode: "create-default", prices: [{ label: "TOTAL", price: { value: 8.39 } }] }])),
      http.get(`${api}/order/cart/c1/checkout`, () => HttpResponse.json({ orderId: null, prices: { withTax: { value: 8.39 }, withoutTax: { value: 6.99 } } })),
      http.post(`${api}/order/cart/c1/checkout`, () => HttpResponse.json({ orderId: 4242, prices: { withTax: { value: 8.39 }, withoutTax: { value: 6.99 } } })),
    );
    const c = ovh();
    const cart = await c.createCart();
    expect(await c.checkAvailability(cart, "resto.fr")).toEqual({ available: true, createPriceCents: 839, premium: false });
    expect(await c.previewCheckout(cart)).toEqual({ totalCents: 839, totalHtCents: 699 });
    expect(await c.checkout(cart)).toEqual({ orderId: "4242", totalCents: 839 });
  });

  it("identifiants refusés -> erreur typée", async () => {
    server.use(tokenHandler);
    const c = createOvhClient({ credentials: { clientId: "id", clientSecret: "mauvais" }, dryRun: false, sleep });
    await expect(c.listDomains()).rejects.toMatchObject({ provider: "ovh", status: 401 });
  });
});

describe("Coolify", () => {
  it("applications, déploiements et statuts", async () => {
    server.use(
      http.get("https://coolify.test/api/v1/applications", () => HttpResponse.json([{ uuid: "a1", name: "resto", fqdn: "https://resto.fr", extra: 1 }])),
      http.get("https://coolify.test/api/v1/deployments/applications/a1", () => HttpResponse.json({ count: 1, deployments: [{ deployment_uuid: "d1", status: "finished", commit: "abc" }] })),
    );
    const c = createCoolifyClient({ baseUrl: "https://coolify.test", token: "t", dryRun: false, sleep });
    expect((await c.listApplications())[0]!.uuid).toBe("a1");
    expect((await c.listDeployments("a1"))[0]!.deployment_uuid).toBe("d1");
    expect(["queued", "in_progress", "finished", "failed", "cancelled-by-user"].map(mapDeploymentStatus)).toEqual(["QUEUED", "IN_PROGRESS", "FINISHED", "FAILED", "CANCELLED"]);
  });
});

describe("Hetzner", () => {
  it("pagine et calcule le coût mensuel", async () => {
    const s = (id: number) => ({
      id, name: `s${id}`, status: "running", backup_window: id === 1 ? "22-02" : null,
      public_net: { ipv4: { ip: `5.0.0.${id}` }, ipv6: null },
      server_type: { name: "cx22", prices: [{ location: "fsn1", price_monthly: { gross: "4.5100" } }] },
      datacenter: { location: { name: "fsn1" } },
    });
    server.use(http.get("https://api.hetzner.cloud/v1/servers", ({ request }) => {
      const page = new URL(request.url).searchParams.get("page");
      return HttpResponse.json(page === "1" ? { servers: [s(1)], meta: { pagination: { next_page: 2 } } } : { servers: [s(2)], meta: { pagination: { next_page: null } } });
    }));
    const list = await createHetznerClient({ token: "t", dryRun: false, sleep }).listServers();
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ externalId: "1", monthlyCostCents: 451, backupsEnabled: true, ipv4: "5.0.0.1" });
  });
});

describe("PageSpeed, RDAP, GitHub", () => {
  it("score Lighthouse", async () => {
    server.use(http.get("https://www.googleapis.com/pagespeedonline/v5/runPagespeed", () =>
      HttpResponse.json({ lighthouseResult: { categories: { performance: { score: 0.87 } }, audits: { "largest-contentful-paint": { numericValue: 2100 } } } })));
    expect(await createPageSpeedClient({ sleep }).run("https://resto.fr")).toMatchObject({ score: 87, lcpMs: 2100 });
  });

  it("RDAP via bootstrap IANA", async () => {
    server.use(
      http.get("https://data.iana.org/rdap/dns.json", () => HttpResponse.json({ services: [[["fr"], ["https://rdap.nic.fr/"]]] })),
      http.get("https://rdap.nic.fr/domain/resto.fr", () => HttpResponse.json({ events: [{ eventAction: "expiration", eventDate: "2027-05-01T00:00:00Z" }] })),
    );
    expect(await createRdapClient({ sleep }).expiration("resto.fr")).toEqual(new Date("2027-05-01T00:00:00Z"));
  });

  it("version de next depuis le lockfile, repli sur package.json", async () => {
    server.use(
      http.get("https://api.github.com/repos/moi/resto/contents/pnpm-lock.yaml", () => new HttpResponse(null, { status: 404 })),
      http.get("https://api.github.com/repos/moi/resto/contents/package-lock.json", () => new HttpResponse(null, { status: 404 })),
      http.get("https://api.github.com/repos/moi/resto/contents/package.json", () => HttpResponse.text('{"dependencies":{"next":"16.4.0"}}')),
    );
    expect(await createGithubClient({ token: "t", sleep }).nextVersion("https://github.com/moi/resto.git", "main")).toBe("16.4.0");
  });
});

describe("webhook signé", () => {
  it("signe, et le récepteur vérifie", async () => {
    let ok = false;
    server.use(http.post("https://hook.test/in", async ({ request }) => {
      const body = await request.text();
      ok = verify("s3cret", Number(request.headers.get("x-cockpit-timestamp")), body, request.headers.get("x-cockpit-signature") ?? "");
      return HttpResponse.json({});
    }));
    await createWebhook({ url: "https://hook.test/in", secret: "s3cret", sleep }).send({ title: "Site down", body: "resto.fr", severity: "CRITICAL" });
    expect(ok).toBe(true);
  });
  it("rejette signature fausse ou trop ancienne", () => {
    const now = Date.now();
    const ts = Math.floor(now / 1000);
    expect(verify("s", ts, "b", sign("autre", ts, "b"), now)).toBe(false);
    expect(verify("s", ts - 301, "b", sign("s", ts - 301, "b"), now)).toBe(false);
    expect(verify("s", ts, "b", sign("s", ts, "b"), now)).toBe(true);
  });
});

describe("node_exporter", () => {
  it("calcule RAM et disque", () => {
    const text = [
      "node_memory_MemTotal_bytes 8e+09",
      "node_memory_MemAvailable_bytes 2e+09",
      'node_filesystem_size_bytes{device="/dev/sda1",fstype="ext4",mountpoint="/"} 1e+11',
      'node_filesystem_avail_bytes{device="/dev/sda1",fstype="ext4",mountpoint="/"} 1.5e+10',
      'node_filesystem_avail_bytes{device="tmpfs",fstype="tmpfs",mountpoint="/run"} 1',
    ].join("\n");
    expect(parseNodeExporter(text)).toEqual({ ramPct: 75, diskPct: 85 });
  });
});
