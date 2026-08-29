import { describe, expect, it, vi } from "vitest";

import { upsertSeedGithubAuthAccount } from "../../../prisma/seed";

describe("seed GitHub auth account", () => {
  it("links a valid configured GitHub account to the seeded user without OAuth tokens", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const prisma = { authAccount: { upsert } } as never;

    await expect(
      upsertSeedGithubAuthAccount(prisma, { ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID: "178917250" }),
    ).resolves.toBe(true);

    expect(upsert).toHaveBeenCalledWith({
      where: { provider_providerAccountId: { provider: "github", providerAccountId: "178917250" } },
      update: { userId: "00000000-0000-4000-8000-000000000001", type: "oauth" },
      create: {
        id: "00000000-0000-4000-8000-000000000900",
        userId: "00000000-0000-4000-8000-000000000001",
        type: "oauth",
        provider: "github",
        providerAccountId: "178917250",
      },
    });
    expect(upsert.mock.calls[0]?.[0]).not.toHaveProperty("create.accessToken");
    expect(upsert.mock.calls[0]?.[0]).not.toHaveProperty("create.refreshToken");
    expect(upsert.mock.calls[0]?.[0]).not.toHaveProperty("create.idToken");
  });

  it("does not create an account for missing or invalid configuration", async () => {
    const upsert = vi.fn();
    const prisma = { authAccount: { upsert } } as never;

    await expect(upsertSeedGithubAuthAccount(prisma, {})).resolves.toBe(false);
    await expect(
      upsertSeedGithubAuthAccount(prisma, { ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID: "178917250x" }),
    ).resolves.toBe(false);

    expect(upsert).not.toHaveBeenCalled();
  });
});
