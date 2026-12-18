import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createPrisma } from "@cockpit/db";

const db = createPrisma(process.env.DATABASE_URL);
const state = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string; sessionId: string; sessionCreatedAt: Date; ip: null; userAgent: null }, limit: 10_000 }));
const checkout = vi.hoisted(() => vi.fn(async () => ({ orderId: "ovh-1", priceCents: 1000 })));

vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/env", () => ({ env: { DRY_RUN: false } }));
vi.mock("@/lib/jobs", () => ({ enqueue: vi.fn(async () => "job") }));
vi.mock("@/lib/providers", () => ({ ovh: async () => ({ checkout }) }));
vi.mock("@/lib/settings", () => ({ getSetting: async () => state.limit }));
vi.mock("@/lib/dal/session", async () => {
  class AuthError extends Error {
    code: string;
    constructor(code: string) { super(code); this.code = code; }
  }
  return {
    AuthError,
    requireUser: async () => { if (!state.actor) throw new AuthError("UNAUTHENTICATED"); return state.actor; },
    requireRecentAuth: (a: { sessionCreatedAt: Date }) => { if (Date.now() - a.sessionCreatedAt.getTime() > 5 * 60_000) throw new AuthError("STEP_UP_REQUIRED"); },
  };
});

const { defineAction, UserError } = await import("@/lib/action");
const { confirmDomainOrder } = await import("@/actions/domains");

const login = (ageMs = 0) => { state.actor = { userId: "u1", email: "admin@cockpit.local", sessionId: "s1", sessionCreatedAt: new Date(Date.now() - ageMs), ip: null, userAgent: null }; };
afterAll(() => db.$disconnect());

describe("defineAction", () => {
  const handler = vi.fn(async (i: { n: number }) => i.n * 2);
  const action = defineAction({ name: "test.double", schema: z.object({ n: z.number() }), audit: false }, handler);
  const sensitive = defineAction({ name: "test.sensitive", schema: z.object({}), stepUp: true, audit: false }, async () => "ok");
  beforeEach(() => { handler.mockClear(); state.actor = null; });

  it("refuse sans session, sans exécuter le handler", async () => {
    expect(await action({ n: 1 })).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
    expect(handler).not.toHaveBeenCalled();
  });
  it("valide les entrées avec Zod", async () => {
    login();
    expect(await action({ n: "x" as never })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await action({ n: 2 })).toEqual({ ok: true, data: 4 });
  });
  it("exige une authentification de moins de 5 min pour les actions sensibles", async () => {
    login(10 * 60_000);
    expect(await sensitive({})).toMatchObject({ ok: false, code: "STEP_UP_REQUIRED" });
    login(60_000);
    expect(await sensitive({})).toEqual({ ok: true, data: "ok" });
  });
  it("ne divulgue jamais le message d'une erreur interne", async () => {
    login();
    const boom = defineAction({ name: "test.boom", schema: z.object({}), audit: false }, async () => { throw new Error("password=hunter2 dans la stack"); });
    const r = await boom({});
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("hunter2");
    const user = defineAction({ name: "test.user", schema: z.object({}), audit: false }, async () => { throw new UserError("Message métier"); });
    expect(await user({})).toEqual({ ok: false, error: "Message métier" });
  });
});

describe("confirmDomainOrder", () => {
  let clientId: string;
  beforeEach(async () => {
    await db.$executeRaw`TRUNCATE "Client", "Domain", "DomainOrder" CASCADE`;
    clientId = (await db.client.create({ data: { legalName: "Resto", contactFirstName: "A", contactLastName: "B", contactEmail: "a@resto.example", addressLine: "1 rue", postalCode: "75001", city: "Paris" } })).id;
    checkout.mockClear();
    state.limit = 10_000;
    login();
  });
  const draft = (name: string, priceCents: number, extra: object = {}) =>
    db.domainOrder.create({ data: { idempotencyKey: randomUUID(), domainName: name, clientId, priceCents, renewPriceCents: 1200, dryRun: false, ovhCartId: "cart", createdById: "u1", ...extra } });

  it("un double clic (même clé, appels concurrents) ne commande qu'une seule fois", async () => {
    const o = await draft("resto-a.fr", 1000);
    const input = { orderId: o.id, idempotencyKey: o.idempotencyKey, confirm: "resto-a.fr" };
    const [a, b] = await Promise.all([confirmDomainOrder(input), confirmDomainOrder(input)]);
    expect(checkout).toHaveBeenCalledTimes(1);
    expect([a, b].filter((r) => r.ok && r.data.duplicate)).toHaveLength(1);
    expect(await db.domain.count({ where: { name: "resto-a.fr", clientId } })).toBe(1);
  });

  it("refuse au-delà du plafond mensuel (dépenses déjà engagées comprises)", async () => {
    state.limit = 2000;
    await draft("deja.fr", 1500, { status: "PAID", submittedAt: new Date() });
    const o = await draft("resto-b.fr", 1000);
    const r = await confirmDomainOrder({ orderId: o.id, idempotencyKey: o.idempotencyKey, confirm: "resto-b.fr" });
    expect(r).toMatchObject({ ok: false, error: "Plafond mensuel atteint." });
    expect(checkout).not.toHaveBeenCalled();
  });

  it("refuse une mauvaise clé, un nom mal retapé et un panier expiré", async () => {
    const o = await draft("resto-c.fr", 1000);
    expect((await confirmDomainOrder({ orderId: o.id, idempotencyKey: randomUUID(), confirm: "resto-c.fr" })).ok).toBe(false);
    expect((await confirmDomainOrder({ orderId: o.id, idempotencyKey: o.idempotencyKey, confirm: "resto-c.com" })).ok).toBe(false);
    const old = await draft("resto-d.fr", 1000, { createdAt: new Date(Date.now() - 31 * 60_000) });
    expect(await confirmDomainOrder({ orderId: old.id, idempotencyKey: old.idempotencyKey, confirm: "resto-d.fr" })).toMatchObject({ ok: false, error: expect.stringContaining("expirée") });
    expect(checkout).not.toHaveBeenCalled();
  });

  it("refuse sans step-up récent", async () => {
    login(10 * 60_000);
    const o = await draft("resto-e.fr", 1000);
    expect(await confirmDomainOrder({ orderId: o.id, idempotencyKey: o.idempotencyKey, confirm: "resto-e.fr" })).toMatchObject({ ok: false, code: "STEP_UP_REQUIRED" });
  });
});
