import http from "node:http";

/** Faux OVH pour les E2E : lectures du panier, du catalogue et de la zone. Journalise chaque appel. */
export const OVH_MOCK_PORT = 3199;
export const E2E_DOMAIN = "bistrot-e2e.fr";
export const E2E_ZONE = "chez-paul-e2e.fr";

const records = [
  { id: 1001, fieldType: "A", subDomain: "", target: "203.0.113.10", ttl: 3600 },
  { id: 1002, fieldType: "MX", subDomain: "", target: "10 mx1.mail.ovh.net.", ttl: 3600 },
];

export function startOvhMock() {
  const calls: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const key = `${req.method} ${url.pathname}`;
    req.resume();
    const json = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (key === "GET /__calls") return json(200, calls);
    calls.push(key);
    if (key === "POST /auth/oauth2/token") return json(200, { access_token: "e2e-token", expires_in: 3600 });
    if (key === "POST /1.0/order/cart") return json(200, { cartId: "cart-e2e" });
    if (key === "POST /1.0/order/cart/cart-e2e/assign") return json(200, null);
    if (key === "GET /1.0/order/cart/cart-e2e/domain") {
      return json(200, [{ action: "create", orderable: true, pricingMode: "create-default", prices: [{ label: "TOTAL", price: { value: 8.39 } }] }]);
    }
    if (key === "GET /1.0/order/catalog/public/domain") {
      return json(200, { plans: [{ planCode: "fr", pricings: [{ capacities: ["renew"], price: 999_000_000, interval: 1 }] }] });
    }
    if (key === `GET /1.0/domain/zone/${E2E_ZONE}/record`) return json(200, records.map((r) => r.id));
    const rec = records.find((r) => key === `GET /1.0/domain/zone/${E2E_ZONE}/record/${r.id}`);
    if (rec) return json(200, rec);
    json(404, { message: `non simulé : ${key}` });
  });
  server.listen(OVH_MOCK_PORT, "127.0.0.1");
  return server;
}
