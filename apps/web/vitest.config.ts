import { defineProject } from "vitest/config";

const src = new URL("./src", import.meta.url).pathname;

// Tests sur la base cockpit_test (rôle propriétaire) ; session, fournisseurs et pg-boss sont simulés.
export default defineProject({
  resolve: { alias: { "@": src, "server-only": new URL("./test/empty.ts", import.meta.url).pathname } },
  test: {
    name: "web",
    include: ["test/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://cockpit_owner:owner_dev_password@127.0.0.1:5433/cockpit_test" },
  },
});
