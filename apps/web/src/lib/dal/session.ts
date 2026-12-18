import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { env } from "@/env";
import { auth } from "../auth";

export const ABSOLUTE_SESSION_MS = 8 * 3600_000;
export const STEP_UP_MS = 5 * 60_000;

export class AuthError extends Error {
  readonly code: "UNAUTHENTICATED" | "SETUP_REQUIRED" | "STEP_UP_REQUIRED" | "FORBIDDEN";
  constructor(code: AuthError["code"]) {
    super(code);
    this.code = code;
  }
}

export interface Actor {
  userId: string;
  email: string;
  sessionId: string;
  sessionCreatedAt: Date;
  ip: string | null;
  userAgent: string | null;
}

const loadSession = cache(async () => {
  const h = await headers();
  const s = await auth.api.getSession({ headers: h });
  return { s, ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, userAgent: h.get("user-agent") };
});

/**
 * Point de contrôle unique : chaque lecture/écriture de données passe par ici.
 * Session valide, durée absolue 8 h, email en liste blanche, TOTP activé (sauf pages d'enrôlement).
 */
export async function requireUser(opts: { allowSetup?: boolean } = {}): Promise<Actor> {
  const { s, ip, userAgent } = await loadSession();
  if (!s) throw new AuthError("UNAUTHENTICATED");
  const createdAt = new Date(s.session.createdAt);
  if (Date.now() - createdAt.getTime() > ABSOLUTE_SESSION_MS) {
    await auth.api.revokeSession({ headers: await headers(), body: { token: s.session.token } }).catch(() => undefined);
    throw new AuthError("UNAUTHENTICATED");
  }
  if (!env.ADMIN_EMAIL_ALLOWLIST.includes(s.user.email.toLowerCase())) throw new AuthError("FORBIDDEN");
  if (!s.user.twoFactorEnabled && !opts.allowSetup) throw new AuthError("SETUP_REQUIRED");
  return { userId: s.user.id, email: s.user.email, sessionId: s.session.id, sessionCreatedAt: createdAt, ip, userAgent };
}

/** Ré-authentification récente (< 5 min) : une nouvelle connexion passkey crée une nouvelle session. */
export function requireRecentAuth(actor: Actor) {
  if (Date.now() - actor.sessionCreatedAt.getTime() > STEP_UP_MS) throw new AuthError("STEP_UP_REQUIRED");
}

/** Variante pour les pages : redirige au lieu de lever une erreur. */
export async function requirePageUser(opts: { allowSetup?: boolean } = {}): Promise<Actor> {
  try {
    return await requireUser(opts);
  } catch (e) {
    if (e instanceof AuthError && e.code === "SETUP_REQUIRED") redirect("/setup");
    redirect("/login");
  }
}
