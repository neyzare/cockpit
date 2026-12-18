import { notificationDue } from "@cockpit/core";
import { channelsFor, sendToChannel, type Channel } from "@cockpit/db";
import type { Message } from "@cockpit/integrations";
import type { Deps } from "../deps.ts";

async function broadcast(deps: Deps, channels: Channel[], m: Message) {
  let sent = 0;
  for (const ch of channels) {
    try {
      await sendToChannel(deps.db, ch, m);
      sent++;
    } catch (e) {
      deps.log.error({ channel: ch.id, err: e instanceof Error ? e.message : String(e) }, "envoi d'alerte impossible");
    }
  }
  return sent;
}

/** Une alerte par incident (+ un rappel à 1 h pour les critiques non acquittés). */
export async function dispatchAlerts(deps: Deps, appUrl = process.env.APP_URL) {
  const now = deps.now();
  const incidents = await deps.db.incident.findMany({ where: { resolvedAt: null }, orderBy: { startedAt: "asc" } });
  const critical = await channelsFor(deps.db, "CRITICAL", "IMMEDIATE");
  const warning = await channelsFor(deps.db, "WARNING", "IMMEDIATE");
  for (const i of incidents) {
    const link = appUrl ? `${appUrl}/incidents` : undefined;
    if (i.severity === "CRITICAL") {
      const due = notificationDue(i, now);
      if (!due) continue;
      await broadcast(deps, critical, { title: due === "reminder" ? `Rappel : ${i.title}` : i.title, body: `Depuis ${i.startedAt.toISOString()}`, severity: "CRITICAL", url: link });
      await deps.db.incident.update({ where: { id: i.id }, data: due === "alert" ? { notifiedAt: now } : { remindedAt: now } });
    } else if (!i.notifiedAt && warning.length) {
      await broadcast(deps, warning, { title: i.title, body: `Depuis ${i.startedAt.toISOString()}`, severity: "WARNING", url: link });
      await deps.db.incident.update({ where: { id: i.id }, data: { notifiedAt: now } });
    }
  }
}

/** Récapitulatif quotidien (8 h, Europe/Paris) : avertissements + échéances à 30 jours. */
export async function sendDigest(deps: Deps) {
  const now = deps.now();
  const since = new Date(now.getTime() - 24 * 3600_000);
  const in30 = new Date(now.getTime() + 30 * 86_400_000);
  const [warnings, domains] = await Promise.all([
    deps.db.incident.findMany({ where: { OR: [{ resolvedAt: null }, { startedAt: { gte: since } }] }, orderBy: { startedAt: "desc" } }),
    deps.db.domain.findMany({ where: { OR: [{ expiresAt: { lt: in30 } }, { autoRenew: false }] }, select: { name: true, expiresAt: true, autoRenew: true } }),
  ]);
  if (warnings.length === 0 && domains.length === 0) return 0;
  const lines = [
    ...warnings.map((w) => `${w.resolvedAt ? "[résolu]" : w.severity === "CRITICAL" ? "[CRITIQUE]" : "[en cours]"} ${w.title}`),
    ...domains.map((d) => `[échéance] ${d.name} ${d.expiresAt ? `expire le ${d.expiresAt.toISOString().slice(0, 10)}` : ""}${d.autoRenew ? "" : " - renouvellement auto DÉSACTIVÉ"}`),
  ];
  const channels = [...(await channelsFor(deps.db, "WARNING", "DIGEST")), ...(await channelsFor(deps.db, "CRITICAL", "DIGEST"))];
  const unique = [...new Map(channels.map((c) => [c.id, c])).values()];
  return broadcast(deps, unique, { title: `Cockpit : récapitulatif du ${now.toISOString().slice(0, 10)}`, body: lines.join("\n"), severity: "WARNING" });
}

/** Le worker se surveille : aucun résultat de check depuis 5 min -> alerte ; sinon ping du service externe (homme mort). */
export async function heartbeat(deps: Deps, pingUrl = process.env.HEARTBEAT_URL) {
  const active = await deps.db.check.count({ where: { enabled: true } });
  const recent = await deps.db.checkResult.count({ where: { checkedAt: { gte: new Date(deps.now().getTime() - 5 * 60_000) } } });
  const healthy = active === 0 || recent > 0;
  if (!healthy) {
    const key = "heartbeat:alertedAt";
    const last = await deps.db.setting.findUnique({ where: { key } });
    const lastAt = last ? new Date((last.value as { at: string }).at) : null;
    if (!lastAt || deps.now().getTime() - lastAt.getTime() > 3600_000) {
      await broadcast(deps, await channelsFor(deps.db, "CRITICAL", "IMMEDIATE"), { title: "Cockpit : aucun check exécuté depuis 5 min", body: "Le worker tourne mais les vérifications sont bloquées.", severity: "CRITICAL" });
      await deps.db.setting.upsert({ where: { key }, create: { key, value: { at: deps.now().toISOString() } }, update: { value: { at: deps.now().toISOString() } } });
    }
  } else if (pingUrl) {
    await fetch(pingUrl, { method: "POST", signal: AbortSignal.timeout(5000) }).catch((e: unknown) => deps.log.warn({ err: String(e) }, "heartbeat externe injoignable"));
  }
  return healthy;
}
