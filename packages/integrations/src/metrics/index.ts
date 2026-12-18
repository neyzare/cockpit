import { z } from "zod";
import { HttpClient } from "../http.ts";

/**
 * RAM et disque via node_exporter, joignable uniquement sur le tailnet (ex. http://100.x.y.z:9100/metrics).
 * Hetzner ne fournit pas ces deux mesures.
 */
export function parseNodeExporter(text: string) {
  const value = (re: RegExp) => {
    const m = re.exec(text);
    return m?.[1] ? Number(m[1]) : null;
  };
  const memTotal = value(/^node_memory_MemTotal_bytes\s+([\d.e+]+)$/m);
  const memAvail = value(/^node_memory_MemAvailable_bytes\s+([\d.e+]+)$/m);
  const fsSize = value(/^node_filesystem_size_bytes\{[^}]*mountpoint="\/"[^}]*\}\s+([\d.e+]+)$/m);
  const fsAvail = value(/^node_filesystem_avail_bytes\{[^}]*mountpoint="\/"[^}]*\}\s+([\d.e+]+)$/m);
  return {
    ramPct: memTotal && memAvail !== null ? Math.round((1 - memAvail / memTotal) * 1000) / 10 : null,
    diskPct: fsSize && fsAvail !== null ? Math.round((1 - fsAvail / fsSize) * 1000) / 10 : null,
  };
}

export async function scrapeNodeExporter(url: string, o: { fetch?: typeof fetch } = {}) {
  const u = new URL(url);
  const http = new HttpClient({ provider: "node_exporter", baseUrl: `${u.origin}/`, fetch: o.fetch, timeoutMs: 5000, retries: 1 });
  const text = await http.request(u.pathname, { schema: z.string(), raw: true, accept: "text/plain" });
  return parseNodeExporter(text);
}
