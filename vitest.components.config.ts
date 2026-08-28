import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    include: ["tests/components/**/*.test.tsx", "tests/components/**/*.test.ts"],
    exclude: ["node_modules", ".next", "test-results", "playwright-report"],
    passWithNoTests: true,
  },
});
