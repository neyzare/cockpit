import "server-only";
import { PgBoss } from "pg-boss";
import { env } from "@/env";

let boss: Promise<PgBoss> | null = null;

/** L'interface ne fait qu'enfiler des jobs ; c'est le worker qui les exécute (et crée le schéma pgboss). */
function getBoss() {
  boss ??= (async () => {
    const b = new PgBoss({ connectionString: env.DATABASE_URL, migrate: false, schedule: false, supervise: false });
    b.on("error", () => undefined);
    await b.start();
    return b;
  })();
  return boss;
}

export async function enqueue(name: string, data: object = {}, opts: { singletonKey?: string } = {}) {
  const b = await getBoss();
  return b.send(name, data, { singletonKey: opts.singletonKey, retryLimit: 2 });
}
