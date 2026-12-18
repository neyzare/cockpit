import "server-only";
import pino from "pino";
import { SENSITIVE_LOG_PATHS } from "@cockpit/core";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "web" },
  redact: { paths: SENSITIVE_LOG_PATHS, censor: "[masqué]" },
});
