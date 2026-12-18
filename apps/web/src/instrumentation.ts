import * as Sentry from "@sentry/nextjs";
import { scrubErrorEvent } from "@cockpit/core/redact";

/** Sentry côté serveur uniquement, actif seulement si SENTRY_DSN est défini (rien ne part du navigateur). */
export function register() {
  if (!process.env.SENTRY_DSN) return;
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    // v11 collecte cookies, en-têtes et corps par défaut : tout est coupé, beforeSend filtre le reste
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    tracesSampleRate: 0,
    beforeSend: scrubErrorEvent,
    beforeBreadcrumb: (b) => (b.category === "console" ? null : b),
  });
}

export const onRequestError = Sentry.captureRequestError;
