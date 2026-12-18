import { defineProject } from "vitest/config";

export default defineProject({ test: { name: "audit-vitrine", include: ["src/**/*.test.ts", "test/**/*.test.ts"] } });
