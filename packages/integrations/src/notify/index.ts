import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { HttpClient } from "../http.ts";

export interface Message {
  title: string;
  body: string;
  severity: "WARNING" | "CRITICAL" | "INFO";
  url?: string;
}

type F = { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> };

export function createResend(o: { apiKey: string; from: string } & F) {
  const http = new HttpClient({ provider: "resend", baseUrl: "https://api.resend.com/", headers: () => ({ authorization: `Bearer ${o.apiKey}` }), fetch: o.fetch, sleep: o.sleep });
  return {
    send: (m: { to: string[]; subject: string; html: string; text?: string; attachments?: { filename: string; content: string }[] }) =>
      http.request("emails", { method: "POST", body: { from: o.from, ...m }, schema: z.looseObject({ id: z.string() }), idempotent: false }),
  };
}

export function createNtfy(o: { url: string; topic: string; token?: string } & F) {
  const http = new HttpClient({
    provider: "ntfy",
    baseUrl: o.url,
    headers: (): Record<string, string> => (o.token ? { authorization: `Bearer ${o.token}` } : {}),
    fetch: o.fetch,
    sleep: o.sleep,
  });
  return {
    send: (m: Message) =>
      http.request("", {
        method: "POST",
        body: { topic: o.topic, title: m.title, message: m.body, priority: m.severity === "CRITICAL" ? 5 : 3, tags: [m.severity === "CRITICAL" ? "rotating_light" : "warning"], click: m.url },
        schema: z.unknown(),
        idempotent: false,
      }),
  };
}

export function createTelegram(o: { botToken: string; chatId: string } & F) {
  const http = new HttpClient({ provider: "telegram", baseUrl: `https://api.telegram.org/bot${o.botToken}/`, fetch: o.fetch, sleep: o.sleep });
  return {
    send: (m: Message) =>
      http.request("sendMessage", { method: "POST", body: { chat_id: o.chatId, text: `${m.severity === "CRITICAL" ? "🔴" : "🟠"} ${m.title}\n${m.body}${m.url ? `\n${m.url}` : ""}`, disable_web_page_preview: true }, schema: z.unknown(), idempotent: false }),
  };
}

/** Signature HMAC-SHA256 de « horodatage.corps » (en-têtes X-Cockpit-Timestamp / X-Cockpit-Signature). */
export function sign(secret: string, timestamp: number, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/** Vérification côté récepteur : signature en temps constant, rejet au-delà de 5 min. */
export function verify(secret: string, timestamp: number, body: string, signature: string, now = Date.now()): boolean {
  if (!Number.isFinite(timestamp) || Math.abs(now / 1000 - timestamp) > 300) return false;
  const expected = Buffer.from(sign(secret, timestamp, body));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function createWebhook(o: { url: string; secret: string } & F) {
  const u = new URL(o.url);
  return {
    async send(m: Message) {
      const body = JSON.stringify({ type: "cockpit.alert", ...m });
      const ts = Math.floor(Date.now() / 1000);
      const http = new HttpClient({
        provider: "webhook",
        baseUrl: `${u.origin}/`,
        headers: () => ({ "x-cockpit-timestamp": String(ts), "x-cockpit-signature": sign(o.secret, ts, body) }),
        fetch: o.fetch,
        sleep: o.sleep,
      });
      // corps déjà sérialisé : on l'envoie tel quel pour que la signature corresponde
      return http.request(u.pathname + u.search, { method: "POST", body: JSON.parse(body) as unknown, schema: z.unknown(), idempotent: false });
    },
  };
}
