import fs from "node:fs";
import { describe, expect, it } from "vitest";

function channel(value: string): number {
  const normalized = Number.parseInt(value, 16) / 255;
  return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function contrast(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const [red, green, blue] = color.slice(1).match(/.{2}/g)!.map(channel);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
}

function token(source: string, name: string): string {
  return source.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1] ?? "";
}

describe("light theme presentation tokens", () => {
  it("keeps primary button text at WCAG AA contrast and preserves dark tokens", () => {
    const source = fs.readFileSync("src/lib/theme/tokens.css", "utf8");
    const lightTokens = source.slice(0, source.indexOf("@media (prefers-color-scheme: dark)"));
    const darkTokens = source.slice(source.indexOf("@media (prefers-color-scheme: dark)"));

    expect(contrast(token(lightTokens, "--primary"), token(lightTokens, "--primary-foreground"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(lightTokens, "--hero"), token(lightTokens, "--hero-foreground"))).toBeGreaterThanOrEqual(4.5);
    expect(token(darkTokens, "--primary")).toBe("#22d3ee");
    expect(token(darkTokens, "--primary-foreground")).toBe("#082f49");
  });

  it("uses the primary contrast pair for an active Add nav action", () => {
    const styles = fs.readFileSync("src/app/globals.css", "utf8");
    expect(styles).toContain(".bottom-nav-add.is-active {\n  background: var(--primary);\n  color: var(--primary-foreground);");
    expect(styles).not.toContain(".bottom-nav-add.is-active {\n  background: var(--primary-foreground);");
  });
});
