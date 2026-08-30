import fs from "node:fs";
import { describe, expect, it } from "vitest";
import Icon, { contentType, size } from "../../src/app/icon";

function pngSize(path: string) {
  const source = fs.readFileSync(path);
  return { width: source.readUInt32BE(16), height: source.readUInt32BE(20) };
}

describe("app icon metadata route", () => {
  it("returns an image Response with declared metadata", () => {
    const response = Icon();

    expect(response).toBeInstanceOf(Response);
    expect(size).toEqual({ width: 32, height: 32 });
    expect(contentType).toBe("image/png");
  });

  it("uses a monochrome source and exact PWA icon dimensions", () => {
    const source = fs.readFileSync("src/app/icon.tsx", "utf8");
    const colors = [...source.matchAll(/#[0-9a-f]{6}/gi)].map(([value]) => value.toLowerCase());

    expect(new Set(colors)).toEqual(new Set(["#000000", "#ffffff"]));
    expect(pngSize("public/icons/icon-192.png")).toEqual({ width: 192, height: 192 });
    expect(pngSize("public/icons/icon-512.png")).toEqual({ width: 512, height: 512 });
    expect(pngSize("public/icons/apple-touch-icon.png")).toEqual({ width: 180, height: 180 });
  });
});
