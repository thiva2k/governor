import fs from "node:fs";
import { describe, expect, it } from "vitest";

const serviceWorkerPath = "public/sw.js";

describe("Governor service-worker cache policy", () => {
  it("precache is limited to the public offline shell assets", () => {
    const source = fs.readFileSync(serviceWorkerPath, "utf8");

    expect(source).toContain("governor-static-v");
    expect(source).toContain('"/manifest.webmanifest"');
    expect(source).toContain('"/offline.html"');
    expect(source).toContain('"/icons/icon-192.png"');
    expect(source).toContain('"/icons/icon-512.png"');
    expect(source).not.toMatch(/\/api\//);
    expect(source).not.toMatch(/background\s*sync/i);
  });

  it("only runtime-caches immutable same-origin Next static GET assets", () => {
    const source = fs.readFileSync(serviceWorkerPath, "utf8");

    expect(source).toContain('url.pathname.startsWith("/_next/static/")');
    expect(source).toContain('request.method !== "GET"');
    expect(source).toContain('cache-control');
    expect(source).toContain("no-store");
    expect(source).toContain("private");
    expect(source).toContain('"navigate"');
  });

  it("limits purge and notification click destinations to Governor-owned routes", () => {
    const source = fs.readFileSync(serviceWorkerPath, "utf8");

    expect(source).toContain("GOVERNOR_PURGE_CACHES");
    expect(source).toContain("GOVERNOR_CACHE_PREFIX");
    expect(source).toContain("new URL(candidate, self.location.origin)");
    expect(source).toContain("url.origin !== self.location.origin");
  });
});
