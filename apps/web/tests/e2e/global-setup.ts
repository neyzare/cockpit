import { execFileSync } from "node:child_process";
import { E2E_ZONE, startOvhMock } from "./ovh-mock";

export const E2E_EMAIL = "e2e@cockpit.local";
export const E2E_PASSWORD = "e2e-password-never-used-in-prod";

/** Base cockpit_test remise à zéro (compte vierge, client, domaine, identifiant OVH), puis faux OVH. */
export default async function globalSetup() {
  execFileSync("node", ["tests/e2e/seed.mts", E2E_EMAIL, E2E_ZONE], { stdio: "inherit" });
  execFileSync("pnpm", ["exec", "tsx", "--conditions=react-server", "scripts/create-admin.ts", E2E_EMAIL], {
    env: { ...process.env, COCKPIT_ADMIN_PASSWORD: E2E_PASSWORD },
    stdio: "inherit",
  });
  const mock = startOvhMock();
  return () => new Promise<void>((r) => mock.close(() => r()));
}
