import { z } from "zod";
import { HttpClient } from "../http.ts";

const schema = z.looseObject({ events: z.array(z.looseObject({ eventAction: z.string(), eventDate: z.string() })).default([]) });
const bootstrapSchema = z.looseObject({ services: z.array(z.tuple([z.array(z.string()), z.array(z.string())])) });

/** Date d'expiration via RDAP (domaines hors OVH). Serveur trouvé via le bootstrap IANA, jamais via une redirection. */
export function createRdapClient(o: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}) {
  const iana = new HttpClient({ provider: "rdap", baseUrl: "https://data.iana.org/rdap/", fetch: o.fetch, sleep: o.sleep });
  let bootstrap: Map<string, string> | null = null;
  return {
    async expiration(domain: string): Promise<Date | null> {
      if (!bootstrap) {
        const b = await iana.request("dns.json", { schema: bootstrapSchema });
        bootstrap = new Map(b.services.flatMap(([tlds, urls]) => tlds.map((t) => [t, urls.find((u) => u.startsWith("https://")) ?? ""] as const)));
      }
      const tld = domain.split(".").pop() ?? "";
      const base = bootstrap.get(tld);
      if (!base) return null;
      const http = new HttpClient({ provider: "rdap", baseUrl: base, fetch: o.fetch, sleep: o.sleep });
      const r = await http.request(`domain/${encodeURIComponent(domain)}`, { schema, accept: "application/rdap+json" });
      const exp = r.events.find((e) => e.eventAction === "expiration");
      return exp ? new Date(exp.eventDate) : null;
    },
  };
}
