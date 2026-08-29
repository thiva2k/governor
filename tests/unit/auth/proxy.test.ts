import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { isPublicPath, protectedProxy } from "../../../src/lib/auth/proxy";

describe("auth proxy boundary", () => {
  it.each([
    "/api/auth/callback/github",
    "/api/auth/signin",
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
  });

  it("redirects an unauthenticated financial request to Auth.js without a loop", () => {
    const request = new NextRequest("https://governor.example/transactions?month=2026-08");
    const response = protectedProxy({ auth: null, nextUrl: request.nextUrl } as never);

    expect(response?.headers.get("location")).toBe(
      "https://governor.example/api/auth/signin?callbackUrl=https%3A%2F%2Fgovernor.example%2Ftransactions%3Fmonth%3D2026-08",
    );
  });

  it("allows an authenticated financial request", () => {
    const request = new NextRequest("https://governor.example/");

    expect(protectedProxy({ auth: { user: { id: "user" } }, nextUrl: request.nextUrl } as never)).toBeUndefined();
  });

  it("wires the root Next.js 16 proxy through Auth.js", async () => {
    vi.doMock("../../../auth", () => ({ auth: (handler: unknown) => handler }));
    const rootProxy = await import("../../../proxy");

    expect(rootProxy.proxy).toBe(protectedProxy);
    expect(rootProxy.config.matcher).toContain("/((?!api/auth|_next/|.*\\.(?:avif|css|gif|ico|jpe?g|js|map|png|svg|txt|webmanifest|woff2?)$).*)");
  });
});
