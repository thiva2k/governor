import { describe, expect, it } from "vitest";
import Icon, { contentType, size } from "../../src/app/icon";

describe("app icon metadata route", () => {
  it("returns an image Response with declared metadata", () => {
    const response = Icon();

    expect(response).toBeInstanceOf(Response);
    expect(size).toEqual({ width: 32, height: 32 });
    expect(contentType).toBe("image/png");
  });
});
