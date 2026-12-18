import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: ["packages/*", "apps/worker", "apps/web"],
    coverage: {
      provider: "v8",
      include: ["packages/core/src/**", "packages/crypto/src/**", "packages/integrations/src/**"],
      exclude: ["**/*.test.ts", "**/index.ts"],
      thresholds: { lines: 80, functions: 80, branches: 75 },
    },
  },
});
