import { DEFAULT_THRESHOLDS, transition, worst, inWindow, type CheckKind, type Status } from "@cockpit/core";
import type { Deps } from "./deps.ts";

export interface CheckOutcome {
  status: Status;
  message: string;
  latencyMs?: number | null;
  details?: Record<string, unknown>;
}

export const CHECK_LABELS: Record<CheckKind, string> = {
  HTTP: "site injoignable", KEYWORD: "contenu attendu absent", TLS: "certificat TLS", DNS: "DNS", DOMAIN_EXPIRY: "expiration du domaine",
  SECURITY_HEADERS: "en-têtes de sécurité", LIGHTHOUSE: "performances", REDIRECTS: "redirections", LEGAL_NOTICE: "obligations légales",
  EMAIL_DNS: "SPF / DMARC", NEXT_VERSION: "version de Next.js",
};

/**
 * Enregistre un résultat : historique, machine à états (anti-bruit), ouverture / fermeture d'incident,
 * statut du check et du site. Les alertes partent ensuite via alerts:dispatch.
 */
export async function recordResult(deps: Deps, checkId: string, outcome: CheckOutcome, thresholds = DEFAULT_THRESHOLDS) {
  const { db } = deps;
  const now = deps.now();
  const check = await db.check.findUniqueOrThrow({ where: { id: checkId }, include: { site: { select: { id: true, name: true } } } });
  const windows = await db.maintenanceWindow.findMany({ where: { OR: [{ siteId: check.siteId }, { siteId: null }], endsAt: { gt: now }, startsAt: { lte: now } } });
  const t = transition(check.type, { status: check.status, consecutiveFailures: check.consecutiveFailures }, outcome.status, inWindow(windows, now), thresholds);

  await db.checkResult.create({
    data: { checkId, siteId: check.siteId, status: outcome.status, latencyMs: outcome.latencyMs ?? null, details: (outcome.details ?? {}) as object, checkedAt: now },
  });

  if (t.resolve) {
    await db.incident.updateMany({ where: { checkId, resolvedAt: null }, data: { resolvedAt: now } });
  }
  if (t.open && (t.next.status === "WARN" || t.next.status === "CRIT")) {
    await db.incident.create({
      data: {
        siteId: check.siteId, checkId, kind: check.type.toLowerCase(),
        severity: t.next.status === "CRIT" ? "CRITICAL" : "WARNING",
        title: `${check.site.name} : ${CHECK_LABELS[check.type]} (${outcome.message})`.slice(0, 300),
        startedAt: now,
      },
    });
  }
  await db.check.update({
    where: { id: checkId },
    data: { status: t.next.status, consecutiveFailures: t.next.consecutiveFailures, lastRunAt: now, lastMessage: outcome.message.slice(0, 500) },
  });
  const statuses = await db.check.findMany({ where: { siteId: check.siteId, enabled: true }, select: { status: true } });
  await db.site.update({ where: { id: check.siteId }, data: { status: worst(statuses.map((s) => s.status)) } });
  return t;
}

/** Incident côté serveur (disque, RAM, sauvegarde, injoignable) : un seul ouvert par type. */
export async function serverIncident(deps: Deps, serverId: string, kind: string, status: Status, title: string) {
  const { db } = deps;
  const open = await db.incident.findFirst({ where: { serverId, kind, resolvedAt: null } });
  if (status === "OK") {
    if (open) await db.incident.update({ where: { id: open.id }, data: { resolvedAt: deps.now() } });
    return;
  }
  if (status !== "WARN" && status !== "CRIT") return;
  const severity = status === "CRIT" ? "CRITICAL" : "WARNING";
  if (open && open.severity === severity) return;
  if (open) await db.incident.update({ where: { id: open.id }, data: { resolvedAt: deps.now() } });
  await db.incident.create({ data: { serverId, kind, severity, title: title.slice(0, 300), startedAt: deps.now() } });
}
