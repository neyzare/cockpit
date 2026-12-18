const SENSITIVE = /^(authorization|cookie|set-cookie|password|code|authcode|secret|token|apikey|api_key|privatekey|ciphertext|wrappeddek)$|token$|secret$|password$|apikey$/i;

export const REDACTED = "[masqué]";

/** Copie profonde avec masquage des champs sensibles (logs, journal d'audit). */
export function redact<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as T;
  if (value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE.test(k) ? REDACTED : redact(v, depth + 1);
  }
  return out as T;
}

export const SENSITIVE_LOG_PATHS = [
  "*.token", "*.secret", "*.password", "*.authorization", "*.code", "*.apiKey", "*.accessToken", "*.refreshToken",
  "req.headers.authorization", "req.headers.cookie", "res.headers['set-cookie']",
];

interface ErrorEventLike {
  request?: { cookies?: unknown; data?: unknown; headers?: Record<string, string>; query_string?: unknown };
  user?: { id?: string | number; email?: string; ip_address?: string | null; [k: string]: unknown };
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  breadcrumbs?: { data?: Record<string, unknown> }[];
}

/**
 * Filtre `beforeSend` de Sentry : rien de personnel ni de secret ne sort.
 * Corps, cookies et paramètres de requête supprimés, en-têtes et contextes masqués, utilisateur réduit à son id.
 */
export function scrubErrorEvent<E extends ErrorEventLike>(event: E): E {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.headers) event.request.headers = redact(event.request.headers);
  }
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.extra) event.extra = redact(event.extra);
  if (event.contexts) event.contexts = redact(event.contexts);
  for (const b of event.breadcrumbs ?? []) if (b.data) b.data = redact(b.data);
  return event;
}
