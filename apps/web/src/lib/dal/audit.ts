import "server-only";
import { z } from "zod";
import { db } from "../db";
import { requireUser } from "./session";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), "date invalide");

export const auditFilterSchema = z.object({
  action: z.string().trim().max(100).optional(),
  result: z.enum(["SUCCESS", "FAILURE", "DENIED"]).optional().or(z.literal("").transform(() => undefined)),
  from: day.optional().or(z.literal("").transform(() => undefined)),
  to: day.optional().or(z.literal("").transform(() => undefined)),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type AuditFilter = z.infer<typeof auditFilterSchema>;

const where = (f: AuditFilter) => ({
  action: f.action ? { startsWith: f.action } : undefined,
  result: f.result,
  at: f.from || f.to ? { gte: f.from ? new Date(`${f.from}T00:00:00Z`) : undefined, lt: f.to ? new Date(new Date(`${f.to}T00:00:00Z`).getTime() + 86_400_000) : undefined } : undefined,
});

export async function searchAudit(f: AuditFilter, pageSize = 50) {
  await requireUser();
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({ where: where(f), orderBy: { at: "desc" }, skip: (f.page - 1) * pageSize, take: pageSize }),
    db.auditLog.count({ where: where(f) }),
  ]);
  return { rows, total, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function* exportAudit(f: AuditFilter) {
  await requireUser();
  let cursor: bigint | undefined;
  for (;;) {
    const batch = await db.auditLog.findMany({ where: where(f), orderBy: { id: "desc" }, take: 1000, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (batch.length === 0) return;
    yield batch;
    cursor = batch.at(-1)?.id;
  }
}
