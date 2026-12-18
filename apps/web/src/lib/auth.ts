import "server-only";
import { passkey } from "@better-auth/passkey";
import { writeAudit } from "@cockpit/db";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { env } from "@/env";
import { db } from "./db";

const appUrl = new URL(env.BETTER_AUTH_URL);
/** Endpoints Better Auth sensibles : exigent une authentification de moins de 5 minutes (step-up). */
const STEP_UP_PATHS = [
  "/passkey/generate-register-options", "/passkey/verify-registration", "/passkey/register", "/two-factor/enable", "/two-factor/get-totp-uri",
  "/passkey/delete-passkey", "/passkey/update-passkey", "/two-factor/disable", "/two-factor/generate-backup-codes", "/change-password", "/revoke-other-sessions"];
const SIGN_IN_PATHS = ["/sign-in/email", "/sign-in/passkey", "/passkey/verify-authentication", "/passkey/authenticate", "/two-factor/verify-totp", "/two-factor/verify-backup-code"];

export const auth = betterAuth({
  appName: "Cockpit",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [appUrl.origin],
  database: prismaAdapter(db, { provider: "postgresql" }),

  // Mot de passe = secours uniquement, toujours suivi du TOTP (jamais de connexion par mot de passe seul).
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 14, maxPasswordLength: 256 },

  session: {
    expiresIn: 30 * 60, // expiration d'inactivité : 30 min (glissante)
    updateAge: 60,
    freshAge: 5 * 60,
    cookieCache: { enabled: false }, // révocation immédiate
  },

  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: 15 * 60, max: 5 },
      "/two-factor/verify-totp": { window: 5 * 60, max: 5 },
      "/two-factor/verify-backup-code": { window: 5 * 60, max: 5 },
      "/passkey/verify-authentication": { window: 60, max: 10 },
      "/passkey/authenticate": { window: 60, max: 10 },
    },
  },

  advanced: {
    // Cookies __Host- : Secure, Path=/, sans Domain, SameSite=Strict
    useSecureCookies: false,
    cookiePrefix: "__Host-cockpit",
    defaultCookieAttributes: { secure: true, httpOnly: true, sameSite: "strict", path: "/" },
    ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
  },

  databaseHooks: {
    user: {
      create: {
        // Aucune inscription publique : seule la liste blanche peut exister
        before: async (user) => {
          if (!env.ADMIN_EMAIL_ALLOWLIST.includes(user.email.toLowerCase())) throw new APIError("FORBIDDEN", { message: "Inscription fermée" });
          return { data: user };
        },
      },
    },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (!STEP_UP_PATHS.includes(ctx.path)) return;
      const session = await getSessionFromCtx(ctx);
      if (!session || Date.now() - new Date(session.session.createdAt).getTime() > 5 * 60_000) {
        throw new APIError("FORBIDDEN", { message: "STEP_UP_REQUIRED" });
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (!SIGN_IN_PATHS.includes(ctx.path) && !STEP_UP_PATHS.includes(ctx.path) && ctx.path !== "/passkey/verify-registration") return;
      const ok = !(ctx.context.returned instanceof Error);
      const userId = ctx.context.newSession?.user.id ?? null;
      const body = (ctx.body ?? {}) as { email?: string };
      await writeAudit(db, {
        actorId: userId,
        action: `auth${ctx.path.replace(/\//g, ".")}`,
        targetType: "user",
        targetId: userId ?? body.email?.toLowerCase(),
        ip: ctx.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
        userAgent: ctx.headers?.get("user-agent") ?? null,
        result: ok ? "SUCCESS" : "FAILURE",
      });
    }),
  },

  plugins: [
    twoFactor({
      issuer: "Cockpit",
      backupCodeOptions: { amount: 10, length: 12 },
      accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 15 * 60 },
    }),
    passkey({ rpID: appUrl.hostname, rpName: "Cockpit", origin: appUrl.origin }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
