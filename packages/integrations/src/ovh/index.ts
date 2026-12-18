import { z } from "zod";
import { HttpClient, IntegrationError, write, type DryRunOptions } from "../http.ts";

export interface OvhCredentials {
  clientId: string;
  clientSecret: string;
}

export interface OvhOptions extends DryRunOptions {
  credentials: OvhCredentials;
  apiBase?: string; // https://eu.api.ovh.com/1.0
  tokenUrl?: string; // https://www.ovh.com/auth/oauth2/token
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number(), scope: z.string().optional() });

const domainSchema = z.looseObject({
  domain: z.string(),
  transferLockStatus: z.enum(["locked", "locking", "unavailable", "unlocked", "unlocking"]),
  whoisOwner: z.string(),
  nameServerType: z.string().optional(),
});
const serviceInfosSchema = z.looseObject({
  expiration: z.string(),
  renew: z.looseObject({ automatic: z.boolean(), forced: z.boolean().optional(), period: z.number().nullable().optional(), deleteAtExpiration: z.boolean().optional() }).nullable(),
});
const recordSchema = z.looseObject({ id: z.number(), fieldType: z.string(), subDomain: z.string(), target: z.string(), ttl: z.number().nullable() });
const dnssecSchema = z.looseObject({ status: z.enum(["disableInProgress", "disabled", "enableInProgress", "enabled"]) });
const priceSchema = z.looseObject({ value: z.number(), currencyCode: z.string().optional() });
const offerSchema = z.looseObject({
  action: z.string(),
  orderable: z.boolean(),
  phase: z.string().optional(),
  pricingMode: z.string().optional(),
  prices: z.array(z.looseObject({ label: z.string(), price: priceSchema })),
});
const orderSchema = z.looseObject({
  orderId: z.number().nullable().optional(),
  prices: z.looseObject({ withTax: priceSchema, withoutTax: priceSchema }),
});
const catalogSchema = z.looseObject({
  plans: z.array(
    z.looseObject({
      planCode: z.string(),
      pricings: z.array(z.looseObject({ capacities: z.array(z.string()), price: z.number(), interval: z.number(), phase: z.number().optional() })),
    }),
  ),
});

export interface OvhRecord {
  externalId: bigint;
  subdomain: string;
  type: string;
  target: string;
  ttl: number | null;
}

/** Prix TTC en centimes. */
const cents = (v: number) => Math.round(v * 100);

export function createOvhClient(o: OvhOptions) {
  let token: { value: string; expiresAt: number } | null = null;
  const tokenHttp = new HttpClient({ provider: "ovh", baseUrl: o.tokenUrl ?? "https://www.ovh.com/auth/oauth2/", fetch: o.fetch, sleep: o.sleep });
  const http = new HttpClient({
    provider: "ovh",
    baseUrl: o.apiBase ?? "https://eu.api.ovh.com/1.0/",
    fetch: o.fetch,
    sleep: o.sleep,
    minIntervalMs: 50,
    headers: async () => ({ authorization: `Bearer ${await accessToken()}` }),
  });

  /** Flux OAuth2 client credentials, jeton renouvelé 60 s avant expiration. */
  async function accessToken(): Promise<string> {
    if (token && token.expiresAt - 60_000 > Date.now()) return token.value;
    const t = await tokenHttp.request("token", {
      method: "POST",
      form: { grant_type: "client_credentials", client_id: o.credentials.clientId, client_secret: o.credentials.clientSecret, scope: "all" },
      schema: tokenSchema,
      idempotent: true,
    });
    token = { value: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 };
    return token.value;
  }

  const enc = encodeURIComponent;
  const zone = (name: string) => `domain/zone/${enc(name)}`;

  return {
    /** « Tester la connexion » : liste les droits accordés au compte de service. */
    async test() {
      const me = await http.request("auth/currentCredential", { schema: z.looseObject({}).nullable().catch(null) });
      const domains = await http.request("domain", { schema: z.array(z.string()) });
      return { ok: true, domains: domains.length, credential: me };
    },

    listDomains: () => http.request("domain", { schema: z.array(z.string()) }),

    async getDomain(name: string) {
      const [d, s] = await Promise.all([
        http.request(`domain/${enc(name)}`, { schema: domainSchema }),
        http.request(`domain/${enc(name)}/serviceInfos`, { schema: serviceInfosSchema }),
      ]);
      const dnssec = await http.request(`${zone(name)}/dnssec`, { schema: dnssecSchema }).catch(() => null);
      return {
        name: d.domain,
        ownerContactId: d.whoisOwner,
        transferLock: d.transferLockStatus === "locked" || d.transferLockStatus === "locking",
        expiresAt: new Date(s.expiration),
        autoRenew: Boolean(s.renew?.automatic) && !s.renew?.deleteAtExpiration,
        dnssec: dnssec?.status === "enabled" || dnssec?.status === "enableInProgress",
      };
    },

    async listRecords(name: string): Promise<OvhRecord[]> {
      const ids = await http.request(`${zone(name)}/record`, { schema: z.array(z.number()) });
      const out: OvhRecord[] = [];
      for (const id of ids) {
        const r = await http.request(`${zone(name)}/record/${id}`, { schema: recordSchema });
        out.push({ externalId: BigInt(r.id), subdomain: r.subDomain, type: r.fieldType, target: r.target, ttl: r.ttl });
      }
      return out;
    },

    createRecord: (name: string, r: { subdomain: string; type: string; target: string; ttl: number | null }) =>
      write(o, `création ${r.type} ${r.subdomain || "@"}.${name}`, r, () =>
        http.request(`${zone(name)}/record`, { method: "POST", body: { fieldType: r.type, subDomain: r.subdomain, target: r.target, ttl: r.ttl ?? 0 }, schema: recordSchema }), null),

    updateRecord: (name: string, id: string, r: { subdomain: string; target: string; ttl: number | null }) =>
      write(o, `modification enregistrement ${id} de ${name}`, r, () =>
        http.request(`${zone(name)}/record/${enc(id)}`, { method: "PUT", body: { subDomain: r.subdomain, target: r.target, ttl: r.ttl ?? 0 }, schema: z.unknown() }), null),

    deleteRecord: (name: string, id: string) =>
      write(o, `suppression enregistrement ${id} de ${name}`, { id }, () =>
        http.request(`${zone(name)}/record/${enc(id)}`, { method: "DELETE", schema: z.unknown() }), null),

    refreshZone: (name: string) =>
      write(o, `rafraîchissement de la zone ${name}`, null, () => http.request(`${zone(name)}/refresh`, { method: "POST", schema: z.unknown(), idempotent: true }), null),

    setAutoRenew: (name: string, automatic: boolean) =>
      write(o, `renouvellement auto ${automatic ? "activé" : "désactivé"} pour ${name}`, { automatic }, () =>
        http.request(`domain/${enc(name)}/serviceInfos`, { method: "PUT", body: { renew: { automatic, deleteAtExpiration: false, forced: false, period: 1 } }, schema: z.unknown() }), null),

    setTransferLock: (name: string, locked: boolean) =>
      write(o, `verrou de transfert ${locked ? "posé" : "levé"} sur ${name}`, { locked }, () =>
        http.request(`domain/${enc(name)}`, { method: "PUT", body: { transferLockStatus: locked ? "locked" : "unlocked" }, schema: z.unknown() }), null),

    setDnssec: (name: string, enabled: boolean) =>
      write(o, `DNSSEC ${enabled ? "activé" : "désactivé"} sur ${name}`, { enabled }, () =>
        http.request(`${zone(name)}/dnssec`, { method: enabled ? "POST" : "DELETE", schema: z.unknown(), idempotent: true }), null),

    /** Lecture seule, mais révèle un secret : l'appelant exige un step-up et journalise. */
    getAuthCode: (name: string) => http.request(`domain/${enc(name)}/authInfo`, { schema: z.string() }),

    /** Prix de renouvellement par extension (catalogue public). */
    async renewPrices(): Promise<Map<string, number>> {
      const catalog = await http.request("order/catalog/public/domain", { query: { ovhSubsidiary: "FR" }, schema: catalogSchema });
      const map = new Map<string, number>();
      for (const plan of catalog.plans) {
        const renew = plan.pricings.find((p) => p.capacities.includes("renew") && p.interval === 1);
        // ponytail: prix du catalogue en 1e-8 € HT, TVA 20 % appliquée ici ; le prix réellement payé vient du checkout
        if (renew) map.set(plan.planCode, Math.round((renew.price / 1e8) * 1.2 * 100));
      }
      return map;
    },

    // ───── Commande (panier) ─────

    async createCart() {
      const cart = await http.request("order/cart", { method: "POST", body: { ovhSubsidiary: "FR" }, schema: z.looseObject({ cartId: z.string() }) });
      await http.request(`order/cart/${enc(cart.cartId)}/assign`, { method: "POST", schema: z.unknown(), idempotent: true });
      return cart.cartId;
    },

    /** Disponibilité + prix de création TTC (centimes). */
    async checkAvailability(cartId: string, domain: string) {
      const offers = await http.request(`order/cart/${enc(cartId)}/domain`, { query: { domain }, schema: z.array(offerSchema) });
      const create = offers.find((x) => x.action === "create" && x.orderable && (x.pricingMode ?? "default") === "default") ?? offers.find((x) => x.action === "create" && x.orderable);
      const total = create?.prices.find((p) => p.label === "TOTAL")?.price.value;
      return { available: Boolean(create), createPriceCents: total === undefined ? null : cents(total), premium: create?.pricingMode?.includes("premium") ?? false };
    },

    /** Crée le contact titulaire (le client), jamais le compte du prestataire. */
    createOwnerContact: (c: {
      organisationName: string; siren: string; legalForm: string; firstName: string; lastName: string; email: string; phone: string;
      address: { line1: string; zip: string; city: string; country: string };
    }) =>
      write(o, `création du contact titulaire ${c.organisationName}`, { organisationName: c.organisationName, siren: c.siren }, async () => {
        const r = await http.request("me/contact", {
          method: "POST",
          body: {
            legalForm: "corporation",
            organisationName: c.organisationName,
            companyNationalIdentificationNumber: c.siren,
            organisationType: c.legalForm,
            firstName: c.firstName,
            lastName: c.lastName,
            email: c.email,
            phone: c.phone,
            language: "fr_FR",
            address: c.address,
          },
          schema: z.looseObject({ id: z.number() }),
        });
        return String(r.id);
      }, "dry-run-contact"),

    async addDomainToCart(cartId: string, domain: string, durationYears: number, ownerContactId: string) {
      const item = await http.request(`order/cart/${enc(cartId)}/domain`, {
        method: "POST", body: { domain, duration: `P${durationYears}Y` }, schema: z.looseObject({ itemId: z.number() }),
      });
      await http.request(`order/cart/${enc(cartId)}/item/${item.itemId}/configuration`, {
        method: "POST", body: { label: "OWNER_CONTACT", value: `/me/contact/${ownerContactId}` }, schema: z.unknown(),
      });
      return item.itemId;
    },

    /** Aperçu de la commande : prix TTC qui sera réellement débité. */
    async previewCheckout(cartId: string) {
      const r = await http.request(`order/cart/${enc(cartId)}/checkout`, { schema: orderSchema });
      return { totalCents: cents(r.prices.withTax.value), totalHtCents: cents(r.prices.withoutTax.value) };
    },

    /** Paiement réel. Jamais réessayé automatiquement (non idempotent). */
    checkout: (cartId: string) =>
      write(o, `validation du panier ${cartId}`, { cartId }, async () => {
        const r = await http.request(`order/cart/${enc(cartId)}/checkout`, {
          method: "POST", body: { autoPayWithPreferredPaymentMethod: true, waiveRetractationPeriod: false }, schema: orderSchema, idempotent: false,
        });
        if (!r.orderId) throw new IntegrationError("ovh", "invalid_response", "commande sans identifiant");
        return { orderId: String(r.orderId), totalCents: cents(r.prices.withTax.value) };
      }, { orderId: "dry-run", totalCents: 0 }),
  };
}

export type OvhClient = ReturnType<typeof createOvhClient>;
