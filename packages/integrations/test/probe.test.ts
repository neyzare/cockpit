import { createServer, type Server } from "node:http";
import type { AddressInfo, LookupFunction } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { probe } from "../src/probe.ts";

let srv: Server;
let port = 0;
beforeAll(async () => {
  srv = createServer((req, res) => {
    if (req.url === "/to-https") { res.writeHead(301, { location: "https://example.invalid/" }); return res.end(); }
    if (req.url === "/to-file") { res.writeHead(302, { location: "file:///etc/passwd" }); return res.end(); }
    res.writeHead(200, { "content-type": "text/html" }).end("<h1>Chez Paul</h1>");
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  port = (srv.address() as AddressInfo).port;
});
afterAll(() => srv.close());

// lookup de test : tout pointe vers le serveur local
const local: LookupFunction = (_h, opts, cb) =>
  (opts as { all?: boolean }).all ? (cb as unknown as (e: null, a: object[]) => void)(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4);

describe("probe", () => {
  it("refuse une cible en IP privée (lookup sûr par défaut)", async () => {
    await expect(probe(`http://localhost:${port}/`, { allowHttp: true })).rejects.toThrow(/interdite/);
  });

  it("refuse http:// sans allowHttp", async () => {
    await expect(probe(`http://localhost:${port}/`, { lookup: local })).rejects.toThrow(/Protocole/);
  });

  it("lit statut, corps et temps de réponse", async () => {
    const r = await probe(`http://site.test:${port}/`, { allowHttp: true, lookup: local });
    expect(r.status).toBe(200);
    expect(r.body).toContain("Chez Paul");
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("refuse une redirection vers un autre protocole", async () => {
    await expect(probe(`http://site.test:${port}/to-file`, { allowHttp: true, lookup: local })).rejects.toThrow(/Protocole/);
  });
});
