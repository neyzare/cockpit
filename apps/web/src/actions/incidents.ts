"use server";
import { z } from "zod";
import { idSchema } from "@cockpit/core";
import { defineAction } from "@/lib/action";
import { db } from "@/lib/db";

/** Acquitter : stoppe le rappel d'alerte, l'incident reste ouvert jusqu'au retour au vert. */
export const acknowledgeIncident = defineAction({ name: "incident.ack", schema: z.object({ id: idSchema }) }, async ({ id }, ctx) => {
  const i = await db.incident.update({ where: { id }, data: { acknowledgedAt: new Date() } });
  ctx.audit = { targetType: "incident", targetId: id, after: { title: i.title } };
  return { ok: true };
});
