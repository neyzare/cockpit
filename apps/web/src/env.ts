import "server-only";
import { z } from "zod";

/** Variables validées au démarrage : l'application refuse de démarrer si l'une manque. */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().startsWith("postgresql://"),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  ADMIN_EMAIL_ALLOWLIST: z.string().min(3).transform((s) => s.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
  ENCRYPTION_MASTER_KEY: z.string().min(40),
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  DRY_RUN: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  MONTHLY_SPEND_LIMIT_CENTS: z.coerce.number().int().min(0).default(10000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
});

const parsed = schema.refine((e) => e.NODE_ENV !== "production" || e.BETTER_AUTH_URL.startsWith("https://") || e.BETTER_AUTH_URL.startsWith("http://localhost"), { path: ["BETTER_AUTH_URL"] }).safeParse(process.env);
if (!parsed.success) {
  // noms des variables seulement, jamais leurs valeurs
  throw new Error(`Configuration invalide : ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
}
export const env = parsed.data;
