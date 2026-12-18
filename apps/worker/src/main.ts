import "reflect-metadata";
import * as Sentry from "@sentry/node";
import { scrubErrorEvent } from "@cockpit/core/redact";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.ts";
import { logger } from "./deps.ts";

// En dev, le .env commun contient aussi l'URL du rôle web : le worker prend toujours son propre rôle.
if (process.env.WORKER_DATABASE_URL) process.env.DATABASE_URL = process.env.WORKER_DATABASE_URL;

// Sentry optionnel : actif seulement si SENTRY_DSN est défini, sans données personnelles
if (process.env.SENTRY_DSN) {
  Sentry.init({ dsn: process.env.SENTRY_DSN, environment: process.env.SENTRY_ENVIRONMENT ?? "production", dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false }, tracesSampleRate: 0, beforeSend: scrubErrorEvent });
}

const required = ["DATABASE_URL", "ENCRYPTION_MASTER_KEY"];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  logger.fatal({ missing }, "configuration incomplète");
  process.exit(1);
}

const app = await NestFactory.create(AppModule, { logger: ["error", "warn"] });
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 4001), process.env.HOST ?? "127.0.0.1");
logger.info({ port: process.env.PORT ?? 4001 }, "worker démarré");
