import { redact } from "@cockpit/core";
import type { PrismaClient } from "./generated/client.ts";

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  ip?: string | null;
  userAgent?: string | null;
  before?: unknown;
  after?: unknown;
  result: "SUCCESS" | "FAILURE" | "DENIED";
  requestId?: string | null;
}

const json = (v: unknown) => (v === undefined || v === null ? undefined : (JSON.parse(JSON.stringify(redact(v), (_k, x: unknown) => (typeof x === "bigint" ? x.toString() : x))) as object));

/** Journal d'audit en ajout seul : les secrets sont masqués avant écriture. */
export function writeAudit(db: PrismaClient, e: AuditEntry) {
  return db.auditLog.create({
    data: {
      actorId: e.actorId ?? null,
      action: e.action,
      targetType: e.targetType,
      targetId: e.targetId,
      ip: e.ip ?? null,
      userAgent: e.userAgent?.slice(0, 500) ?? null,
      before: json(e.before),
      after: json(e.after),
      result: e.result,
      requestId: e.requestId ?? null,
    },
    select: { id: true },
  });
}
