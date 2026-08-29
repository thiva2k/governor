import { describe, expect, it } from "vitest";
import fs from "node:fs";

describe("dark theme presentation tokens", () => {
  it("defines a prefers-color-scheme dark token set and applies semantic component tokens", () => {
    const tokens = fs.readFileSync("src/lib/theme/tokens.css", "utf8");
    const styles = fs.readFileSync("src/app/globals.css", "utf8");

    expect(tokens).toContain("@media (prefers-color-scheme: dark)");
    expect(tokens).toContain("--background:");
    expect(tokens).toContain("--card:");
    expect(tokens).toContain("--foreground:");
    expect(styles).toContain("var(--card-foreground)");
    expect(styles).toContain("var(--primary)");
    expect((styles.match(/{/g) ?? []).length).toBe((styles.match(/}/g) ?? []).length);
  });
});
