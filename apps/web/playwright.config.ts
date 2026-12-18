import { defineConfig, devices } from "@playwright/test";

// E2E sur la base cockpit_test, en dry-run, contre le build de production (`next build` au préalable).
process.loadEnvFile(new URL("../../.env", import.meta.url));
const toTestDb = (url = "") => url.replace(/\/cockpit(\?|$)/, "/cockpit_test$1");
const PORT = 3200; // distinct du dev (3100) pour pouvoir lancer les E2E pendant pnpm dev

export const e2eEnv = {
  DATABASE_URL: toTestDb(process.env.DATABASE_URL),
  MIGRATE_DATABASE_URL: toTestDb(process.env.MIGRATE_DATABASE_URL),
  BETTER_AUTH_URL: `http://localhost:${PORT}`,
  ADMIN_EMAIL_ALLOWLIST: "e2e@cockpit.local",
  DRY_RUN: "true",
  OVH_ENDPOINT_OVERRIDE: "http://127.0.0.1:3199",
};
Object.assign(process.env, e2eEnv);

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: "cp -R .next/static .next/standalone/apps/web/.next/ && node .next/standalone/apps/web/server.js", url: `http://localhost:${PORT}/api/health`, reuseExistingServer: false, env: { ...process.env, ...e2eEnv, PORT: String(PORT), HOSTNAME: "localhost" } as Record<string, string> },
});
