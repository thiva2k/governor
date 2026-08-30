import fs from "node:fs";
import { describe, expect, it } from "vitest";

const tokenSource = fs.readFileSync("src/lib/theme/tokens.css", "utf8");
const styleSource = fs.readFileSync("src/app/globals.css", "utf8");

const allowedHex = new Set([
  "#000000",
  "#0a0a0a",
  "#ffffff",
  "#a3a3a3",
  "#737373",
  "#2f2f2f",
  "#0d0d0d",
  "#1a1a1a",
]);

describe("Black Ledger presentation contract", () => {
  it("uses only the approved monochrome palette", () => {
    const values = [...tokenSource.matchAll(/#[0-9a-f]{6}/gi)].map(([value]) => value.toLowerCase());

    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => allowedHex.has(value))).toBe(true);
    expect(tokenSource).not.toMatch(/#(?:075985|0891b2|22d3ee|d97706|dc2626|fb7185)/i);
  });

  it("is dark-only with disciplined shape and motion tokens", () => {
    expect(tokenSource).toContain("color-scheme: dark");
    expect(tokenSource).not.toContain("prefers-color-scheme: dark");
    expect(tokenSource).toContain("--radius-control: 2px");
    expect(tokenSource).toContain("--radius-surface: 0");
    expect(tokenSource).toContain("--motion-fast: 180ms");
    expect(tokenSource).toContain("--motion-standard: 320ms");
    expect(tokenSource).toContain("--motion-progress: 600ms");
  });

  it("does not use gradients or colored shadows", () => {
    expect(styleSource).not.toMatch(/gradient\s*\(/i);
    expect(styleSource).not.toMatch(/box-shadow\s*:/i);
  });
});
