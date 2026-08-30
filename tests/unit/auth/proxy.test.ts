import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it, vi } from "vitest";

import { isPublicPath, protectedProxy } from "../../../src/lib/auth/proxy";

describe("auth proxy boundary", () => {
  it.each([
    "/api/auth/callback/github",
    "/api/auth/signin",
    "/api/auth",
    "/signin",
    "/icon",
    "/_next/static/chunks/app.js",
    "/_next/image?url=%2Ficon.png",
    "/icons/icon-192.png",
    "/manifest.webmanifest",
  ])("leaves public Auth.js and static paths reachable: %s", (pathname) => {
    expect(isPublicPath(pathname)).toBe(true);
  });

  it("requires authentication for financial UI and API paths", () => {
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/transactions")).toBe(false);
    expect(isPublicPath("/api/financial/transactions")).toBe(false);
    expect(isPublicPath("/api/authentication")).toBe(false);
    expect(isPublicPath("/api/authz/roles")).toBe(false);
  });

  it.each(["/api/authentication", "/api/authz/roles"])(
    "redirects similarly prefixed non-Auth API paths: %s",
    (pathname) => {
      const request = new NextRequest(`https://governor.example${pathname}`);
      const response = protectedProxy({ auth: null, nextUrl: request.nextUrl } as never);

    expect(response?.headers.get("location")).toContain("/signin?callbackUrl=");
    },
  );

  it("redirects an unauthenticated financial request to Auth.js without a loop", () => {
    const request = new NextRequest("https://governor.example/transactions?month=2026-08");
    const response = protectedProxy({ auth: null, nextUrl: request.nextUrl } as never);

    expect(response?.status).toBe(307);
    expect(response?.headers.get("location")).toBe(
      "https://governor.example/signin?callbackUrl=https%3A%2F%2Fgovernor.example%2Ftransactions%3Fmonth%3D2026-08",
    );
  });

  it("allows an authenticated financial request", () => {
    const request = new NextRequest("https://governor.example/");

    expect(protectedProxy({ auth: { user: { id: "user" } }, nextUrl: request.nextUrl } as never)).toBeUndefined();
  });

  it("exports Auth.js directly so its authorized callback controls redirects", async () => {
    const authProxy = vi.fn();
    vi.doMock("../../../auth", () => ({ auth: authProxy }));
    const rootProxy = await import("../../../src/proxy");

    expect(rootProxy.proxy).toBe(authProxy);
  });

  it.each([
    ["/api/auth", false],
    ["/api/auth/callback/github", false],
    ["/signin", false],
    ["/icon", false],
    ["/api/authentication", true],
    ["/api/authz/roles", true],
    ["/", true],
    ["/transactions", true],
    ["/api/financial/transactions", true],
    ["/_next/static/chunks/app.js", false],
    ["/_next/image?url=%2Ficon.png", false],
    ["/icons/icon-192.png", false],
    ["/manifest.webmanifest", false],
  ])("matches root proxy config for %s: %s", async (url, expected) => {
    vi.resetModules();
    vi.doMock("../../../auth", () => ({ auth: (handler: unknown) => handler }));
    const { config } = await import("../../../src/proxy");

    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(expected);
  });
});
