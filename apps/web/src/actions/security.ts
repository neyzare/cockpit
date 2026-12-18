"use server";
import { headers } from "next/headers";
import { z } from "zod";
import { defineAction, UserError } from "@/lib/action";
import { auth } from "@/lib/auth";

/** Révocation d'une session (autre appareil). Le jeton ne quitte jamais le serveur. */
export const revokeSession = defineAction({ name: "auth.session.revoke", schema: z.object({ id: z.string().min(1).max(100) }) }, async ({ id }, ctx) => {
  const h = await headers();
  const sessions = await auth.api.listSessions({ headers: h });
  const target = sessions.find((s) => s.id === id);
  if (!target) throw new UserError("Session introuvable.");
  if (target.id === ctx.actor.sessionId) throw new UserError("Utilise « Se déconnecter » pour la session courante.");
  await auth.api.revokeSession({ headers: h, body: { token: target.token } });
  ctx.audit = { targetType: "session", targetId: target.id };
  return { ok: true };
});
