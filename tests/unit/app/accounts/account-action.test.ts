import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../src/lib/policy/server-action-auth.ts", () => ({ authorizeSessionOwner: vi.fn() }));

import { saveAccountAction } from "../../../../src/app/(app)/accounts/actions";

const owner = "11111111-2222-4333-8444-aaaaaaaaaaaa";

describe("account action", () => {
  it("rejects unauthenticated requests before account persistence", async () => {
    const accounts = { save: vi.fn() };
    await expect(saveAccountAction(new FormData(), { authOwner: async () => null, accounts })).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(accounts.save).not.toHaveBeenCalled();
  });

  it("does not accept account credentials and uses the authenticated owner", async () => {
    const form = new FormData();
    form.set("name", "Cash reserve"); form.set("bank", "Commercial Bank"); form.set("accountType", "SAVINGS"); form.set("currentBalance", "1000.00"); form.set("idempotencyKey", "account-create-1"); form.set("password", "do-not-store");
    const accounts = { save: vi.fn() };
    await expect(saveAccountAction(form, { authOwner: async () => owner, accounts })).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(accounts.save).not.toHaveBeenCalled();
  });
});
