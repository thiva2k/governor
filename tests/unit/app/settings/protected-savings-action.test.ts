import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../src/lib/policy/server-action-auth.ts", () => ({
  authorizeSessionOwner: vi.fn(),
}));

import { setProtectedSavingsVisibilityAction } from "../../../../src/app/(app)/settings/actions";

const owner = "11111111-2222-4333-8444-aaaaaaaaaaaa";

function formData(entries: readonly [string, string][]): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.set(name, value);
  return data;
}

describe("protected savings visibility action", () => {
  it("fails closed before a settings query for an unauthenticated request", async () => {
    const settings = { findForOwner: vi.fn(), applyVisibility: vi.fn() };

    await expect(
      setProtectedSavingsVisibilityAction(
        formData([["visibility", "HIDDEN"], ["expectedVersion", "0"], ["idempotencyKey", "hide-1"]]),
        { authOwner: async () => null, settings },
      ),
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(settings.findForOwner).not.toHaveBeenCalled();
  });

  it("rejects malformed versions before any financial write", async () => {
    const settings = { findForOwner: vi.fn(), applyVisibility: vi.fn() };

    await expect(
      setProtectedSavingsVisibilityAction(
        formData([["visibility", "VISIBLE"], ["expectedVersion", "stale"], ["idempotencyKey", "show-1"]]),
        { authOwner: async () => owner, settings },
      ),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(settings.findForOwner).not.toHaveBeenCalled();
    expect(settings.applyVisibility).not.toHaveBeenCalled();
  });
});
