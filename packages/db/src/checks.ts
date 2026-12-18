import { CHECK_INTERVALS, parseThresholds, type CheckKind, type Thresholds } from "@cockpit/core";
import type { PrismaClient } from "./generated/client.ts";

/** Seuils d'alerte en vigueur (Réglages > Seuils), défauts du tableau 2.6 sinon. */
export async function loadThresholds(db: PrismaClient): Promise<Thresholds> {
  const row = await db.setting.findUnique({ where: { key: "thresholds" } });
  return parseThresholds(row?.value);
}

/** Crée les checks par défaut d'un site (tableau 2.6), sans toucher à ceux qui existent. */
export async function ensureChecks(db: PrismaClient, siteId: string) {
  for (const [type, intervalSeconds] of Object.entries(CHECK_INTERVALS) as [CheckKind, number][]) {
    await db.check.upsert({ where: { siteId_type: { siteId, type } }, create: { siteId, type, intervalSeconds }, update: {} });
  }
}
