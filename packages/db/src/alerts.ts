import { createNtfy, createResend, createTelegram, createWebhook, type Message } from "@cockpit/integrations";
import type { PrismaClient } from "./generated/client.ts";
import { loadCredential } from "./credentials.ts";

export interface Channel {
  id: string;
  type: "EMAIL" | "NTFY" | "TELEGRAM" | "WEBHOOK";
  config: unknown;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Envoie un message sur un canal ; les secrets viennent des identifiants chiffrés (usage READ). */
export async function sendToChannel(db: PrismaClient, channel: Channel, m: Message) {
  const cfg = (channel.config ?? {}) as { to?: string };
  switch (channel.type) {
    case "EMAIL": {
      const s = await loadCredential(db, "resend", "READ");
      if (!s || !cfg.to) throw new Error("Canal email incomplet (Resend ou destinataire)");
      await createResend(s).send({ to: [cfg.to], subject: `[${m.severity}] ${m.title}`, html: `<p>${esc(m.body).replace(/\n/g, "<br>")}</p>${m.url ? `<p><a href="${esc(m.url)}">${esc(m.url)}</a></p>` : ""}` });
      return;
    }
    case "NTFY": {
      const s = await loadCredential(db, "ntfy", "READ");
      if (!s) throw new Error("ntfy non configuré");
      await createNtfy(s).send(m);
      return;
    }
    case "TELEGRAM": {
      const s = await loadCredential(db, "telegram", "READ");
      if (!s) throw new Error("Telegram non configuré");
      await createTelegram(s).send(m);
      return;
    }
    case "WEBHOOK": {
      const s = await loadCredential(db, "webhook", "READ");
      if (!s) throw new Error("Webhook non configuré");
      await createWebhook(s).send(m);
      return;
    }
  }
}

/** Canaux concernés par une sévérité et un mode (immédiat / digest). */
export function channelsFor(db: PrismaClient, severity: "WARNING" | "CRITICAL", mode: "IMMEDIATE" | "DIGEST") {
  return db.alertChannel.findMany({ where: { enabled: true, rules: { some: { severity, mode } } }, select: { id: true, type: true, config: true } });
}
