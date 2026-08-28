import { describe, expect, it } from "vitest";
import fs from "node:fs";

const requiredFiles = [
  "tsconfig.json",
  "next.config.mjs",
  "eslint.config.mjs",
  "postcss.config.mjs",
  "tailwind.config.ts",
  "prisma/schema.prisma",
  "src/app/layout.tsx",
  "src/app/page.tsx",
  "src/app/globals.css",
  "src/app/icon.tsx",
  "src/lib/theme/tokens.css",
  "src/lib/env.ts",
  "vitest.config.ts",
  "playwright.config.ts",
  "README.md",
];

describe("Task 01 foundation scaffold", () => {
  it("creates required project files", () => {
    for (const file of requiredFiles) {
      expect(fs.existsSync(file), `${file} should exist`).toBe(true);
    }
  });

  it("exposes baseline scripts", () => {
    const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const expectedScripts = [
      "lint",
      "typecheck",
      "test:unit",
      "test:integration",
      "test:components",
      "test:e2e",
      "build",
    ];
    for (const script of expectedScripts) {
      expect(
        typeof packageJson?.scripts?.[script],
        `${script} script missing`,
      ).toBe("string");
    }
  });
});
