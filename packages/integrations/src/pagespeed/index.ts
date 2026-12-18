import { z } from "zod";
import { HttpClient } from "../http.ts";

const schema = z.looseObject({
  lighthouseResult: z.looseObject({
    categories: z.looseObject({ performance: z.looseObject({ score: z.number().nullable() }) }),
    audits: z.record(z.string(), z.looseObject({ numericValue: z.number().optional() })),
  }),
});

export function createPageSpeedClient(o: { apiKey?: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> }) {
  const http = new HttpClient({ provider: "pagespeed", baseUrl: "https://www.googleapis.com/pagespeedonline/v5/", fetch: o.fetch, sleep: o.sleep, timeoutMs: 90_000, retries: 1 });
  return {
    async run(url: string, strategy: "mobile" | "desktop" = "mobile") {
      const r = await http.request("runPagespeed", { query: { url, strategy, category: "performance", key: o.apiKey }, schema });
      const a = r.lighthouseResult.audits;
      return {
        score: Math.round((r.lighthouseResult.categories.performance.score ?? 0) * 100),
        lcpMs: a["largest-contentful-paint"]?.numericValue ?? null,
        cls: a["cumulative-layout-shift"]?.numericValue ?? null,
        tbtMs: a["total-blocking-time"]?.numericValue ?? null,
      };
    },
  };
}
