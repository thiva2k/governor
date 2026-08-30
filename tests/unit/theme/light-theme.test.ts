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

describe("Black Ledger contrast", () => {
  it("keeps primary and instrument contrast above WCAG AAA", () => {
    const source = fs.readFileSync("src/lib/theme/tokens.css", "utf8");

    expect(contrast(token(source, "--primary"), token(source, "--primary-foreground"))).toBeGreaterThanOrEqual(7);
    expect(contrast(token(source, "--hero"), token(source, "--hero-foreground"))).toBeGreaterThanOrEqual(7);
  });

  it("uses the primary contrast pair for the Add nav action", () => {
    const styles = fs.readFileSync("src/app/globals.css", "utf8");
    expect(styles).toMatch(/\.bottom-nav-add[\s\S]*background:\s*var\(--primary\)[\s\S]*color:\s*var\(--primary-foreground\)/);
  });
});
