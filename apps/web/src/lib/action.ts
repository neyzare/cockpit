import "server-only";
import { randomUUID } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import type { z } from "zod";
import { IntegrationError } from "@cockpit/integrations";
import { writeAudit } from "@cockpit/db";
import { db } from "./db";
import { AuthError, requireRecentAuth, requireUser, type Actor } from "./dal/session";
import { logger } from "./logger";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string; fieldErrors?: Record<string, string> };

/** Erreur métier dont le message peut être montré tel quel. */
export class UserError extends Error {}

export interface ActionContext {
  actor: Actor;
  requestId: string;
  /** Avant/après à journaliser (masqué automatiquement). */
  audit: { targetType?: string; targetId?: string; before?: unknown; after?: unknown };
}

interface Options<S extends z.ZodType> {
  name: string;
  schema: S;
  stepUp?: boolean;
  audit?: boolean;
}

/**
 * Enveloppe de toutes les Server Actions (endpoints publics) :
 * session -> step-up éventuel -> validation Zod -> exécution -> journal d'audit -> erreur générique.
 */
export function defineAction<S extends z.ZodType, T>(opts: Options<S>, handler: (input: z.infer<S>, ctx: ActionContext) => Promise<T>) {
  return async (raw: z.input<S>): Promise<ActionResult<T>> => {
    const requestId = randomUUID();
    let actor: Actor;
    try {
      actor = await requireUser();
      if (opts.stepUp) requireRecentAuth(actor);
    } catch (e) {
      const code = e instanceof AuthError ? e.code : "UNAUTHENTICATED";
      return { ok: false, code, error: code === "STEP_UP_REQUIRED" ? "Confirme ton identité avec ta passkey." : "Session invalide." };
    }
    const parsed = opts.schema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors = Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message]));
      return { ok: false, code: "VALIDATION", error: "Données invalides.", fieldErrors };
    }
    const ctx: ActionContext = { actor, requestId, audit: {} };
    const record = (result: "SUCCESS" | "FAILURE" | "DENIED") =>
      opts.audit === false
        ? Promise.resolve()
        : writeAudit(db, { actorId: actor.userId, action: opts.name, ip: actor.ip, userAgent: actor.userAgent, requestId, result, ...ctx.audit }).then(() => undefined);
    try {
      const data = await handler(parsed.data, ctx);
      await record("SUCCESS");
      return { ok: true, data };
    } catch (e) {
      await record(e instanceof UserError ? "DENIED" : "FAILURE").catch(() => undefined);
      if (e instanceof UserError) return { ok: false, error: e.message };
      if (e instanceof IntegrationError) {
        logger.warn({ requestId, action: opts.name, provider: e.provider, kind: e.kind, status: e.status }, "erreur fournisseur");
        return { ok: false, error: `Le fournisseur ${e.provider} n'a pas répondu correctement (réf. ${requestId.slice(0, 8)}).` };
      }
      logger.error({ requestId, action: opts.name, err: e instanceof Error ? { name: e.name, message: e.message } : String(e) }, "échec d'action");
      // les erreurs d'action sont rattrapées ici, onRequestError ne les voit pas (no-op sans SENTRY_DSN)
      Sentry.captureException(e, { tags: { action: opts.name, requestId } });
      return { ok: false, error: `Erreur interne (réf. ${requestId.slice(0, 8)}).` };
    }
  };
}
