import { describe, expect, it } from "vitest";
import fs from "node:fs";

const requiredFiles = [
  "tsconfig.json",
  "next.config.mjs",
  "eslint.config.mjs",
  "postcss.config.mjs",
  "tailwind.config.ts",
  "prisma.config.ts",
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

  it("uses current, reproducible framework configuration", () => {
    const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const tsconfig = JSON.parse(fs.readFileSync("tsconfig.json", "utf8"));
    const prismaSchema = fs.readFileSync("prisma/schema.prisma", "utf8");
    const prismaConfig = fs.readFileSync("prisma.config.ts", "utf8");
    const globalsCss = fs.readFileSync("src/app/globals.css", "utf8");
    const vitestConfig = fs.readFileSync("vitest.config.ts", "utf8");
    const ciWorkflow = fs.readFileSync(".github/workflows/ci.yml", "utf8");

    expect(packageJson.type).toBe("module");
    expect(packageJson.scripts.build).toBe("next build");
    expect(packageJson.dependencies["@prisma/client"]).toBe("7.10.0");
    expect(packageJson.devDependencies.prisma).toBe("7.10.0");
    expect(tsconfig.compilerOptions.strict).toBe(true);
    expect(tsconfig.compilerOptions.baseUrl).toBeUndefined();
    expect(tsconfig.compilerOptions.ignoreDeprecations).toBeUndefined();
    expect(globalsCss).toContain('@import "tailwindcss";');
    expect(vitestConfig).toContain('"tests/bootstrap/**/*.test.ts"');
    expect(prismaSchema).toMatch(/provider\s*=\s*"prisma-client"/);
    expect(prismaSchema).toMatch(/output\s*=\s*"\.\.\/src\/generated\/prisma"/);
    expect(prismaSchema).not.toMatch(/\b(url|directUrl)\s*=/);
    expect(prismaConfig).toContain('schema: "prisma/schema.prisma"');
    expect(prismaConfig).toContain("datasource:");
    expect(ciWorkflow).toContain("main");
    expect(ciWorkflow).toContain('"feat/**"');
    expect(ciWorkflow).toContain("playwright install --with-deps chromium");
  });

  it("documents only foundation environment configuration with placeholders", () => {
    const envExample = fs.readFileSync(".env.example", "utf8");

    expect(envExample).toContain("DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE");
    expect(envExample).not.toMatch(/^(AUTH_SECRET|NEXTAUTH_SECRET|GITHUB_SECRET|QSTASH_TOKEN|CRON_SECRET)=/m);
  });
});
