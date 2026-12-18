import { z } from "zod";

export type Status = "OK" | "WARN" | "CRIT" | "UNKNOWN";
export type CheckKind =
  | "HTTP" | "KEYWORD" | "TLS" | "DNS" | "DOMAIN_EXPIRY" | "SECURITY_HEADERS"
  | "LIGHTHOUSE" | "REDIRECTS" | "LEGAL_NOTICE" | "EMAIL_DNS" | "NEXT_VERSION";

/** Fréquences du tableau 2.6 (secondes). */
export const CHECK_INTERVALS: Record<CheckKind, number> = {
  HTTP: 60,
  KEYWORD: 300,
  TLS: 6 * 3600,
  DNS: 15 * 60,
  DOMAIN_EXPIRY: 24 * 3600,
  SECURITY_HEADERS: 24 * 3600,
  REDIRECTS: 24 * 3600,
  EMAIL_DNS: 24 * 3600,
  LIGHTHOUSE: 7 * 24 * 3600,
  LEGAL_NOTICE: 7 * 24 * 3600,
  NEXT_VERSION: 7 * 24 * 3600,
};

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

/** Seuils d'alerte, réglables dans Réglages > Seuils (clé Setting "thresholds"). */
export const thresholdsSchema = z
  .object({
    tlsWarnDays: int(1, 90), tlsCritDays: int(0, 60),
    domainWarnDays: int(1, 180), domainCritDays: int(0, 90),
    lighthouseWarn: int(1, 100), lighthouseCrit: int(0, 99),
    diskWarnPct: int(1, 99), diskCritPct: int(2, 100),
    ramWarnPct: int(1, 100), ramWindowMinutes: int(2, 120),
    backupMaxHours: int(1, 24 * 14),
    confirmations: int(1, 10),
  })
  .refine((t) => t.tlsWarnDays > t.tlsCritDays, { path: ["tlsWarnDays"], message: "Doit dépasser le seuil critique" })
  .refine((t) => t.domainWarnDays > t.domainCritDays, { path: ["domainWarnDays"], message: "Doit dépasser le seuil critique" })
  .refine((t) => t.lighthouseWarn > t.lighthouseCrit, { path: ["lighthouseWarn"], message: "Doit dépasser le seuil critique" })
  .refine((t) => t.diskCritPct > t.diskWarnPct, { path: ["diskCritPct"], message: "Doit dépasser le seuil d'avertissement" });
export type Thresholds = z.infer<typeof thresholdsSchema>;

export const DEFAULT_THRESHOLDS: Thresholds = {
  tlsWarnDays: 21, tlsCritDays: 7,
  domainWarnDays: 30, domainCritDays: 7,
  lighthouseWarn: 90, lighthouseCrit: 70,
  diskWarnPct: 80, diskCritPct: 95,
  ramWarnPct: 90, ramWindowMinutes: 10,
  backupMaxHours: 48,
  confirmations: 2,
};

/** Valeur stockée -> seuils complets (un réglage partiel ou invalide retombe sur les défauts). */
export function parseThresholds(value: unknown): Thresholds {
  const r = thresholdsSchema.safeParse({ ...DEFAULT_THRESHOLDS, ...(value && typeof value === "object" ? value : {}) });
  return r.success ? r.data : DEFAULT_THRESHOLDS;
}

/** Checks soumis à confirmation (N échecs consécutifs avant alerte, anti-bruit). */
export const CONFIRMED_KINDS: readonly CheckKind[] = ["HTTP", "KEYWORD", "DNS"];

export const DAY_MS = 86_400_000;
export const daysUntil = (date: Date, now = new Date()) => Math.floor((date.getTime() - now.getTime()) / DAY_MS);

export function tlsStatus(daysLeft: number, t = DEFAULT_THRESHOLDS): Status {
  if (daysLeft < t.tlsCritDays) return "CRIT";
  if (daysLeft < t.tlsWarnDays) return "WARN";
  return "OK";
}

export function domainExpiryStatus(daysLeft: number | null, autoRenew: boolean, t = DEFAULT_THRESHOLDS): Status {
  if (!autoRenew) return "CRIT";
  if (daysLeft === null) return "UNKNOWN";
  if (daysLeft < t.domainCritDays) return "CRIT";
  if (daysLeft < t.domainWarnDays) return "WARN";
  return "OK";
}

export function lighthouseStatus(score: number, t = DEFAULT_THRESHOLDS): Status {
  if (score < t.lighthouseCrit) return "CRIT";
  if (score < t.lighthouseWarn) return "WARN";
  return "OK";
}

export function diskStatus(pct: number, t = DEFAULT_THRESHOLDS): Status {
  if (pct > t.diskCritPct) return "CRIT";
  if (pct > t.diskWarnPct) return "WARN";
  return "OK";
}

/** RAM au-dessus du seuil sur toutes les mesures de la fenêtre (au moins 2 mesures). */
export function ramStatus(samples: { pct: number; at: Date }[], now = new Date(), t = DEFAULT_THRESHOLDS): Status {
  const recent = samples.filter((s) => now.getTime() - s.at.getTime() <= t.ramWindowMinutes * 60_000);
  if (recent.length < 2) return "UNKNOWN";
  return recent.every((s) => s.pct > t.ramWarnPct) ? "WARN" : "OK";
}

export function backupStatus(last: Date | null, now = new Date(), t = DEFAULT_THRESHOLDS): Status {
  if (!last) return "WARN";
  return now.getTime() - last.getTime() > t.backupMaxHours * 3600_000 ? "WARN" : "OK";
}

export type Grade = "A" | "B" | "C" | "D" | "E" | "F";

/** Note des en-têtes de sécurité, insensible à la casse des noms. */
export function gradeSecurityHeaders(headers: Record<string, string | undefined>): { grade: Grade; missing: string[] } {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v ?? ""]));
  const csp = h["content-security-policy"] ?? "";
  const hstsAge = Number(/max-age=(\d+)/i.exec(h["strict-transport-security"] ?? "")?.[1] ?? 0);
  const criteria: [string, number, boolean][] = [
    ["Content-Security-Policy", 25, csp.length > 0],
    ["Strict-Transport-Security (≥ 6 mois)", 25, hstsAge >= 15_552_000],
    ["X-Content-Type-Options", 15, (h["x-content-type-options"] ?? "").toLowerCase() === "nosniff"],
    ["Referrer-Policy", 15, Boolean(h["referrer-policy"])],
    ["Permissions-Policy", 10, Boolean(h["permissions-policy"])],
    ["Protection anti-iframe", 10, Boolean(h["x-frame-options"]) || /frame-ancestors/i.test(csp)],
  ];
  const score = criteria.reduce((s, [, pts, ok]) => s + (ok ? pts : 0), 0);
  const grade: Grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 45 ? "D" : score >= 30 ? "E" : "F";
  return { grade, missing: criteria.filter(([, , ok]) => !ok).map(([name]) => name) };
}

export const gradeStatus = (g: Grade): Status => (g === "A" || g === "B" ? "OK" : "WARN");

/** Pire statut d'une liste (pour la carte d'un site). */
export function worst(statuses: Status[]): Status {
  const rank: Record<Status, number> = { OK: 0, UNKNOWN: 1, WARN: 2, CRIT: 3 };
  return statuses.reduce<Status>((w, s) => (rank[s] > rank[w] ? s : w), "OK");
}

export interface CheckState {
  status: Status;
  consecutiveFailures: number;
}

export interface Transition {
  next: CheckState;
  open: boolean; // ouvrir un incident
  resolve: boolean; // fermer l'incident en cours
}

/**
 * Machine à états d'un check. Un résultat non OK n'est retenu qu'après N essais consécutifs.
 * Pendant une fenêtre de maintenance, on enregistre mais on n'ouvre pas d'incident.
 */
export function transition(kind: CheckKind, prev: CheckState, result: Status, inMaintenance = false, t = DEFAULT_THRESHOLDS): Transition {
  if (result === "OK") {
    return { next: { status: "OK", consecutiveFailures: 0 }, open: false, resolve: prev.status === "WARN" || prev.status === "CRIT" };
  }
  if (result === "UNKNOWN") return { next: prev, open: false, resolve: false };
  const failures = prev.consecutiveFailures + 1;
  const confirmed = failures >= (CONFIRMED_KINDS.includes(kind) ? t.confirmations : 1);
  if (!confirmed) return { next: { status: prev.status, consecutiveFailures: failures }, open: false, resolve: false };
  const escalated = prev.status !== result;
  return {
    next: { status: result, consecutiveFailures: failures },
    // nouvel incident si on passe d'un état sain à dégradé, ou de WARN à CRIT (l'ancien est fermé)
    open: escalated && !inMaintenance,
    resolve: escalated && (prev.status === "WARN" || prev.status === "CRIT"),
  };
}

export interface NotifiableIncident {
  severity: "WARNING" | "CRITICAL";
  notifiedAt: Date | null;
  remindedAt: Date | null;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
}

/** Une seule alerte par incident + un rappel après 1 h. Les avertissements partent dans le digest. */
export function notificationDue(i: NotifiableIncident, now = new Date()): "alert" | "reminder" | null {
  if (i.severity !== "CRITICAL" || i.resolvedAt || i.acknowledgedAt) return null;
  if (!i.notifiedAt) return "alert";
  if (!i.remindedAt && now.getTime() - i.notifiedAt.getTime() >= 3600_000) return "reminder";
  return null;
}

export function inWindow(windows: { startsAt: Date; endsAt: Date }[], now = new Date()): boolean {
  return windows.some((w) => w.startsAt <= now && now < w.endsAt);
}
