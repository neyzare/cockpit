"use server";
import { z } from "zod";
import { idSchema } from "@cockpit/core";
import { defineAction, UserError } from "@/lib/action";
import { db } from "@/lib/db";
import { hetzner } from "@/lib/providers";

export const updateServer = defineAction(
  {
    name: "server.update",
    schema: z.object({
      id: idSchema,
      role: z.enum(["CLIENTS", "PERSO", "COCKPIT", ""]).transform((r) => (r === "" ? null : r)),
      // node_exporter : uniquement une adresse du tailnet (100.64.0.0/10) ou un nom MagicDNS
      metricsUrl: z.string().trim().refine((u) => u === "" || /^http:\/\/(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net):\d{2,5}\/metrics$/.test(u), "URL node_exporter du tailnet attendue, ex. http://100.101.1.2:9100/metrics").transform((u) => u || null),
    }),
  },
  async ({ id, role, metricsUrl }, ctx) => {
    const before = await db.server.findUniqueOrThrow({ where: { id }, select: { role: true, metricsUrl: true } });
    await db.server.update({ where: { id }, data: { role, metricsUrl } });
    ctx.audit = { targetType: "server", targetId: id, before, after: { role, metricsUrl } };
    return { id };
  },
);

/** Seule action d'écriture sur un serveur : redémarrage doux, double confirmation (nom retapé + passkey). */
export const rebootServer = defineAction({ name: "server.reboot", schema: z.object({ id: idSchema, confirm: z.string() }), stepUp: true }, async ({ id, confirm }, ctx) => {
  const s = await db.server.findUniqueOrThrow({ where: { id } });
  if (confirm !== s.name) throw new UserError("Le nom saisi ne correspond pas.");
  ctx.audit = { targetType: "server", targetId: id, after: { name: s.name } };
  await (await hetzner("WRITE")).reboot(s.externalId);
  return { ok: true };
});
