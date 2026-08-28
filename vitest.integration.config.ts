import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["tests/integration/**/*.test.ts", "tests/integration/**/*.test.tsx"],
    exclude: ["node_modules", ".next", "test-results", "playwright-report"],
    passWithNoTests: true,
  },
});
