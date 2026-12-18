import { z } from "zod";
import { HttpClient, write, type DryRunOptions } from "../http.ts";

export interface HetznerOptions extends DryRunOptions {
  token: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const serverSchema = z.looseObject({
  id: z.number(),
  name: z.string(),
  status: z.string(),
  public_net: z.looseObject({ ipv4: z.looseObject({ ip: z.string() }).nullable(), ipv6: z.looseObject({ ip: z.string() }).nullable() }),
  server_type: z.looseObject({
    name: z.string(),
    prices: z.array(z.looseObject({ location: z.string(), price_monthly: z.looseObject({ gross: z.string() }) })),
  }),
  datacenter: z.looseObject({ location: z.looseObject({ name: z.string() }) }),
  backup_window: z.string().nullable(),
});
const pageSchema = z.looseObject({
  servers: z.array(serverSchema),
  meta: z.looseObject({ pagination: z.looseObject({ next_page: z.number().nullable() }) }).optional(),
});
const imageSchema = z.looseObject({
  images: z.array(z.looseObject({ id: z.number(), type: z.string(), created: z.string(), created_from: z.looseObject({ id: z.number() }).nullable().optional() })),
});
const metricsSchema = z.looseObject({
  metrics: z.looseObject({ time_series: z.record(z.string(), z.looseObject({ values: z.array(z.tuple([z.number(), z.string()])) })) }),
});

export function createHetznerClient(o: HetznerOptions) {
  const http = new HttpClient({
    provider: "hetzner",
    baseUrl: o.baseUrl ?? "https://api.hetzner.cloud/v1/",
    headers: () => ({ authorization: `Bearer ${o.token}` }),
    fetch: o.fetch,
    sleep: o.sleep,
    minIntervalMs: 100,
  });

  async function listServers() {
    const all: z.infer<typeof serverSchema>[] = [];
    for (let page: number | null = 1; page; ) {
      const r: z.infer<typeof pageSchema> = await http.request("servers", { query: { page, per_page: 50 }, schema: pageSchema });
      all.push(...r.servers);
      page = r.meta?.pagination.next_page ?? null;
    }
    return all.map((s) => {
      const location = s.datacenter.location.name;
      const price = s.server_type.prices.find((p) => p.location === location) ?? s.server_type.prices[0];
      return {
        externalId: String(s.id),
        name: s.name,
        status: s.status,
        ipv4: s.public_net.ipv4?.ip ?? null,
        ipv6: s.public_net.ipv6?.ip ?? null,
        serverType: s.server_type.name,
        location,
        monthlyCostCents: price ? Math.round(Number(price.price_monthly.gross) * 100) : 0,
        backupsEnabled: s.backup_window !== null,
      };
    });
  }

  return {
    async test() {
      const servers = await listServers();
      return { ok: true, servers: servers.length };
    },
    listServers,

    /** Dernière sauvegarde et dernier snapshot d'un serveur. */
    async lastImages(serverId: string) {
      const [backups, snapshots] = await Promise.all([
        http.request("images", { query: { type: "backup", bound_to: serverId, sort: "created:desc" }, schema: imageSchema }),
        http.request("images", { query: { type: "snapshot", sort: "created:desc", per_page: 50 }, schema: imageSchema }),
      ]);
      const snap = snapshots.images.find((i) => String(i.created_from?.id) === serverId);
      return {
        lastBackupAt: backups.images[0] ? new Date(backups.images[0].created) : null,
        lastSnapshotAt: snap ? new Date(snap.created) : null,
      };
    },

    /** CPU moyen (%) des 10 dernières minutes. L'API Hetzner ne fournit ni RAM ni taux de remplissage disque. */
    async cpuPercent(serverId: string, now = new Date()) {
      const start = new Date(now.getTime() - 10 * 60_000);
      const r = await http.request(`servers/${encodeURIComponent(serverId)}/metrics`, {
        query: { type: "cpu", start: start.toISOString(), end: now.toISOString(), step: 60 },
        schema: metricsSchema,
      });
      const values = r.metrics.time_series.cpu?.values.map(([, v]) => Number(v)) ?? [];
      return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    },

    reboot: (serverId: string) =>
      write(o, `redémarrage du serveur ${serverId}`, { serverId }, () =>
        http.request(`servers/${encodeURIComponent(serverId)}/actions/reboot`, { method: "POST", schema: z.unknown(), idempotent: false }), null),
  };
}

export type HetznerClient = ReturnType<typeof createHetznerClient>;
