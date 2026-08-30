import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { isAllowedGithubAccount } from "../../../src/lib/auth/callback";
import { configuredGithubProviderAccountId } from "../../../src/lib/auth/identity";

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

describe("allowed GitHub identity configuration", () => {
  it.each([undefined, "", "thiva2k", "178917250.0", "-178917250"])(
    "fails closed for %j",
    (configuredId) => {
      expect(
        configuredGithubProviderAccountId({
          ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID: configuredId,
        }),
      ).toBeUndefined();
      expect(
        isAllowedGithubAccount(
          { provider: "github", providerAccountId: "178917250" },
          configuredGithubProviderAccountId({
            ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID: configuredId,
          }),
        ),
      ).toBe(false);
    },
  );
});

describe("Auth.js App Router route", () => {
  it("configures GitHub OAuth with GitHub's issuer", async () => {
    vi.resetModules();

    let providers: Array<Record<string, unknown>> | undefined;
    let pages: Record<string, string> | undefined;
    vi.doMock("next-auth", () => ({
      default: (config: { pages?: Record<string, string>; providers?: Array<Record<string, unknown>> }) => {
        providers = config.providers;
        pages = config.pages;
        return { handlers: { GET: vi.fn(), POST: vi.fn() }, auth: vi.fn() };
      },
    }));
    vi.doMock("next-auth/providers/github", () => ({
      default: (options: Record<string, unknown>) => ({ id: "github", ...options }),
    }));

    await import("../../../auth");

    const githubProvider = providers?.find((provider) => provider.id === "github");
    expect(githubProvider?.issuer).toBe("https://github.com/login/oauth");
    expect(pages).toEqual({ signIn: "/signin" });
  });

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
