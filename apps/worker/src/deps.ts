import pino from "pino";
import { SENSITIVE_LOG_PATHS } from "@cockpit/core";
import type { PrismaClient } from "@cockpit/db";

export const logger = pino({ level: process.env.LOG_LEVEL ?? "info", base: { service: "worker" }, redact: { paths: SENSITIVE_LOG_PATHS, censor: "[masqué]" } });

export interface Deps {
  db: PrismaClient;
  log: pino.Logger;
  now: () => Date;
}

/** Trace l'état de la dernière synchro d'un fournisseur (affiché sur le tableau de bord). */
export async function markSync(deps: Deps, provider: string, result: { ok: boolean; error?: string }) {
  const key = `sync:${provider}`;
  const prev = await deps.db.setting.findUnique({ where: { key } });
  const value = result.ok
    ? { ok: true, at: deps.now().toISOString() }
    : { ...((prev?.value as object | null) ?? {}), ok: false, error: result.error?.slice(0, 200) };
  await deps.db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}
