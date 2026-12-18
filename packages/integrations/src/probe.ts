import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import type { TLSSocket } from "node:tls";
import { isForbiddenIp } from "@cockpit/core";

export interface ProbeResult {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  latencyMs: number;
  remoteAddress?: string;
  redirects: string[];
  cert?: { validTo: Date; issuer: string; subject: string; daysLeft: number };
}

/** lookup qui refuse toute IP interdite AU MOMENT DE LA CONNEXION (protège aussi du DNS rebinding). */
export const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as unknown as { address: string; family: number }[];
    const bad = list.find((a) => isForbiddenIp(a.address));
    if (bad || list.length === 0) return callback(new Error(`Adresse interdite pour ${hostname}`), "", 4);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    const [first] = list;
    if (!first) return callback(new Error(`Aucune adresse pour ${hostname}`), "", 4);
    callback(null, first.address, first.family);
  });
};

export interface ProbeOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  /** Autorise un premier saut en http:// (check de redirection HTTP -> HTTPS). */
  allowHttp?: boolean;
  /** Remplace safeLookup (tests uniquement). */
  lookup?: LookupFunction;
  rejectUnauthorized?: boolean;
}

function once(url: URL, o: Required<Pick<ProbeOptions, "timeoutMs" | "maxBytes">> & ProbeOptions) {
  return new Promise<Omit<ProbeResult, "redirects" | "url">>((resolve, reject) => {
    const started = performance.now();
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        lookup: o.lookup ?? safeLookup,
        timeout: o.timeoutMs,
        headers: { "user-agent": "CockpitMonitor/1.0", accept: "text/html,*/*" },
        rejectUnauthorized: o.rejectUnauthorized ?? true,
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let cert: ProbeResult["cert"];
        const socket = res.socket as TLSSocket;
        if (typeof socket.getPeerCertificate === "function") {
          const c = socket.getPeerCertificate();
          if (c?.valid_to) {
            const validTo = new Date(c.valid_to);
            cert = {
              validTo,
              issuer: String(c.issuer?.O ?? c.issuer?.CN ?? ""),
              subject: String(c.subject?.CN ?? ""),
              daysLeft: Math.floor((validTo.getTime() - Date.now()) / 86_400_000),
            };
          }
        }
        const remoteAddress = socket.remoteAddress;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= o.maxBytes) chunks.push(chunk);
          else res.destroy();
        });
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : (v ?? "")])),
            body: Buffer.concat(chunks).toString("utf8"),
            latencyMs: Math.round(performance.now() - started),
            remoteAddress,
            cert,
          });
        res.on("end", done);
        res.on("close", done);
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("Délai dépassé")));
    req.on("error", reject);
    req.end();
  });
}

/** Requête GET contrôlée : https seulement (sauf allowHttp au 1er saut), IP publiques, redirections revalidées. */
export async function probe(raw: string, opts: ProbeOptions = {}): Promise<ProbeResult> {
  const o = { timeoutMs: 10_000, maxBytes: 2_000_000, maxRedirects: 5, ...opts };
  const redirects: string[] = [];
  let url = new URL(raw);
  for (let hop = 0; ; hop++) {
    if (url.protocol !== "https:" && !(url.protocol === "http:" && o.allowHttp && hop === 0)) {
      throw new Error(`Protocole refusé : ${url.protocol}`);
    }
    if (url.username || url.password) throw new Error("Identifiants interdits dans l'URL");
    const res = await once(url, o);
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop >= o.maxRedirects) throw new Error("Trop de redirections");
      url = new URL(location, url);
      redirects.push(url.toString());
      continue;
    }
    return { ...res, url: url.toString(), redirects };
  }
}
