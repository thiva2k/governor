import { describe, expect, it } from "vitest";
import fs from "node:fs";

const requiredFiles = [
  "tsconfig.json",
  "next.config.mjs",
  "eslint.config.mjs",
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
    const nextConfig = fs.readFileSync("next.config.mjs", "utf8");
    const vitestConfig = fs.readFileSync("vitest.config.ts", "utf8");
    const ciWorkflow = fs.readFileSync(".github/workflows/ci.yml", "utf8");

    expect(packageJson.type).toBe("module");
    expect(packageJson.scripts.build).toBe("next build");
    expect(packageJson.dependencies["@prisma/client"]).toBe("7.10.0");
    expect(packageJson.devDependencies.prisma).toBe("7.10.0");
    expect(tsconfig.compilerOptions.strict).toBe(true);
    expect(tsconfig.compilerOptions.baseUrl).toBeUndefined();
    expect(tsconfig.compilerOptions.ignoreDeprecations).toBeUndefined();
    expect(globalsCss).not.toContain("tailwindcss");
    expect(globalsCss).toContain(".app-main");
    expect(fs.existsSync("tailwind.config.ts")).toBe(false);
    expect(fs.existsSync("postcss.config.mjs")).toBe(false);
    expect(packageJson.devDependencies.tailwindcss).toBeUndefined();
    expect(packageJson.devDependencies["@tailwindcss/postcss"]).toBeUndefined();
    expect(packageJson.devDependencies.postcss).toBeUndefined();
    expect(packageJson.devDependencies.autoprefixer).toBeUndefined();
    expect(fs.readFileSync("src/app/(app)/layout.tsx", "utf8")).toContain('className="screen-reveal app-main"');
    expect(nextConfig).toContain("useTypeScriptCli: false");
    expect(vitestConfig).toContain('"tests/bootstrap/**/*.test.ts"');
    expect(vitestConfig).toContain('"tests/unit/**/*.test.ts"');
    expect(prismaSchema).toMatch(/provider\s*=\s*"prisma-client"/);
    expect(prismaSchema).toMatch(/output\s*=\s*"\.\.\/src\/generated\/prisma"/);
    expect(prismaSchema).not.toMatch(/\b(url|directUrl)\s*=/);
    expect(prismaConfig).toContain('schema: "prisma/schema.prisma"');
    expect(prismaConfig).toContain("datasource:");
    expect(ciWorkflow).toContain("main");
    expect(ciWorkflow).toContain('"feat/**"');
    expect(ciWorkflow).toContain("pnpm exec prisma generate");
    expect(ciWorkflow).toContain("pnpm exec prisma migrate deploy");
    expect(ciWorkflow).toContain("AUTH_TEST_DATABASE_URL:");
    expect(ciWorkflow).not.toContain("playwright install");
    expect(ciWorkflow).not.toContain("pnpm test:e2e");
    expect(ciWorkflow.indexOf("pnpm exec prisma migrate deploy")).toBeLessThan(ciWorkflow.indexOf("pnpm test:integration"));
  });

  it("documents only foundation environment configuration with placeholders", () => {
    const envExample = fs.readFileSync(".env.example", "utf8");

    expect(envExample).toContain("DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE");
  });

  it("uses black PWA chrome in metadata and the install manifest", () => {
    const layout = fs.readFileSync("src/app/layout.tsx", "utf8");
    const manifest = JSON.parse(fs.readFileSync("public/manifest.webmanifest", "utf8"));

    expect(layout).toContain('themeColor: "#000000"');
    expect(manifest.background_color).toBe("#000000");
    expect(manifest.theme_color).toBe("#000000");
  });
});
