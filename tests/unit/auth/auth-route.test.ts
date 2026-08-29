import { describe, expect, it, vi } from "vitest";

import { isAllowedGithubAccount } from "../../../src/lib/auth/callback";

describe("GitHub OAuth callback authorization", () => {
  const allowedId = "178917250";

  it.each([
    ["missing account", undefined, false],
    ["missing provider", { providerAccountId: allowedId }, false],
    ["wrong provider", { provider: "google", providerAccountId: allowedId }, false],
    ["missing provider id", { provider: "github" }, false],
    ["non-numeric provider id", { provider: "github", providerAccountId: "thiva2k" }, false],
    ["mismatched numeric provider id", { provider: "github", providerAccountId: "178917251" }, false],
    ["exact immutable numeric provider id", { provider: "github", providerAccountId: allowedId }, true],
  ])("allows only the configured owner for %s", (_scenario, account, expected) => {
    expect(isAllowedGithubAccount(account, allowedId)).toBe(expected);
  });
});

describe("Auth.js App Router route", () => {
  it("exports the canonical Auth.js GET and POST handlers", async () => {
    const GET = vi.fn();
    const POST = vi.fn();

    vi.doMock("../../../auth", () => ({ handlers: { GET, POST } }));
    const route = await import("../../../src/app/api/auth/[...nextauth]/route");

    expect(route.GET).toBe(GET);
    expect(route.POST).toBe(POST);
  });

  it("gets sessions only through the server Auth.js helper", async () => {
    const session = { user: { name: "Owner" }, expires: "2030-01-01" };
    vi.resetModules();
    vi.doMock("../../../auth", () => ({ auth: vi.fn().mockResolvedValue(session) }));
    const { getServerSession } = await import("../../../src/lib/auth/session");

    await expect(getServerSession()).resolves.toEqual(session);
  });
});
