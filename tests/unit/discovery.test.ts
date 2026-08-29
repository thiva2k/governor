import { describe, expect, it } from "vitest";

describe("unit test discovery", () => {
  it("executes from the configured tests/unit path", () => {
    expect(import.meta.url).toContain("/tests/unit/");
  });
});
