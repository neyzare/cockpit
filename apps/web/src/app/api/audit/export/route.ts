import { writeAudit } from "@cockpit/db";
import { db } from "@/lib/db";
import { auditFilterSchema, exportAudit } from "@/lib/dal/audit";
import { AuthError, requireUser } from "@/lib/dal/session";

// Neutralise l'injection de formules dans les tableurs (=, +, -, @ en tête de cellule)
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v, (_k, x: unknown) => (typeof x === "bigint" ? x.toString() : x));
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export async function GET(req: Request) {
  let actor;
  try {
    actor = await requireUser();
  } catch (e) {
    return new Response(null, { status: e instanceof AuthError && e.code === "FORBIDDEN" ? 403 : 401 });
  }
  const parsed = auditFilterSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return new Response(null, { status: 400 });
  await writeAudit(db, { actorId: actor.userId, action: "audit.export", ip: actor.ip, userAgent: actor.userAgent, after: parsed.data, result: "SUCCESS" });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(enc.encode("\uFEFFid;date;acteur;action;cible_type;cible_id;resultat;ip;user_agent;avant;apres\n"));
      for await (const batch of exportAudit(parsed.data)) {
        for (const r of batch) {
          controller.enqueue(enc.encode([r.id.toString(), r.at.toISOString(), r.actorId, r.action, r.targetType, r.targetId, r.result, r.ip, r.userAgent, r.before, r.after].map(cell).join(";") + "\n"));
        }
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" } });
}
