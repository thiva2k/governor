import fs from "node:fs";

import { describe, expect, it } from "vitest";

describe("merchant rule seed contract", () => {
  it("declares ordered, stable identities for all fallback mappings without overwriting edited defaults", () => {
    const seed = fs.readFileSync("prisma/seed.ts", "utf8");
    for (const mapping of ["Uber", "Uber Eats", "Uber One", "Apple", "iCloud", "OpenAI", "ChatGPT", "Truecaller"]) {
      expect(seed).toContain(mapping);
    }
    expect(seed.indexOf("Uber Eats")).toBeLessThan(seed.indexOf('pattern: "Uber"'));
    expect(seed).toMatch(/merchantRule\.upsert\([\s\S]*?update:\s*\{\}/);
  });
});
