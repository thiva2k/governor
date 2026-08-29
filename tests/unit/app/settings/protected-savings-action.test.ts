import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { setProtectedSavingsVisibilityAction } from "../../../../../src/app/(app)/settings/actions";

const owner = "11111111-2222-4333-8444-aaaaaaaaaaaa";

describe("protected savings visibility action", () => {
  it("fails closed before a settings query for an unauthenticated request", async () => {
    const settings = { findForOwner: vi.fn() };

    await expect(
      setProtectedSavingsVisibilityAction(
        new FormData([["visibility", "HIDDEN"], ["expectedVersion", "0"], ["idempotencyKey", "hide-1"]]),
        { authOwner: async () => null, settings },
      ),
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(settings.findForOwner).not.toHaveBeenCalled();
  });

  it("rejects malformed versions before any financial write", async () => {
    const settings = { findForOwner: vi.fn(), applyVisibility: vi.fn() };

    await expect(
      setProtectedSavingsVisibilityAction(
        new FormData([["visibility", "VISIBLE"], ["expectedVersion", "stale"], ["idempotencyKey", "show-1"]]),
        { authOwner: async () => owner, settings },
      ),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(settings.findForOwner).not.toHaveBeenCalled();
    expect(settings.applyVisibility).not.toHaveBeenCalled();
  });
});
