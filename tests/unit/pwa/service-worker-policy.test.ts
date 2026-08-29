import fs from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const serviceWorkerPath = "public/sw.js";

type PushEventLike = {
  data?: { json: () => unknown };
  waitUntil: (promise: Promise<unknown>) => void;
};

function loadPushHandler(showNotification: ReturnType<typeof vi.fn>) {
  const listeners: Record<string, (event: PushEventLike) => void> = {};
  runInNewContext(fs.readFileSync(serviceWorkerPath, "utf8"), {
    Promise,
    Set,
    URL,
    caches: {
      delete: async () => true,
      keys: async () => [],
      match: async () => undefined,
      open: async () => ({ addAll: async () => undefined, put: async () => undefined }),
    },
    self: {
      addEventListener: (type: string, listener: (event: PushEventLike) => void) => {
        listeners[type] = listener;
      },
      clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async () => undefined },
      location: { origin: "https://governor.test" },
      registration: { showNotification },
    },
  });
  return listeners.push;
}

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

  it("keeps the worker CSP restrictive while allowing same-origin fetches", () => {
    const vercelConfig = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    const workerHeaders = vercelConfig.headers.find(
      (entry: { source: string }) => entry.source === "/sw.js",
    ).headers;
    const csp = workerHeaders.find(
      (header: { key: string }) => header.key === "Content-Security-Policy",
    ).value;

    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("connect-src 'none'");
    expect(workerHeaders).toContainEqual({
      key: "Cache-Control",
      value: "no-cache, no-store, must-revalidate",
    });
  });

  it("rejects oversized push routes and icons before URL parsing", async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const push = loadPushHandler(showNotification);
    const pending: Promise<unknown>[] = [];

    push({
      data: {
        json: () => ({
          icon: `/${"i".repeat(257)}`,
          url: `/${"r".repeat(513)}`,
        }),
      },
      waitUntil: (promise) => pending.push(promise),
    });
    await Promise.all(pending);

    expect(showNotification).toHaveBeenCalledWith("Governor", {
      body: "",
      data: { route: "/" },
      icon: "/icons/icon-192.png",
    });
  });
});
