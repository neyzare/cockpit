import { defineProject } from "vitest/config";

// Tests d'intégration sur la base cockpit_test (rôle propriétaire : les droits applicatifs sont testés ailleurs)
export default defineProject({
  test: {
    name: "worker",
    include: ["test/**/*.test.ts"],
    fileParallelism: false,
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://cockpit_owner:owner_dev_password@127.0.0.1:5433/cockpit_test" },
  },
});
