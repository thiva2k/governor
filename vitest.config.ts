import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: [
      "tests/bootstrap/**/*.test.ts",
      "tests/bootstrap/**/*.test.tsx",
      "tests/unit/**/*.test.ts",
      "tests/unit/**/*.test.tsx",
    ],
    exclude: ["node_modules", ".next", "test-results", "playwright-report"],
  },
});
