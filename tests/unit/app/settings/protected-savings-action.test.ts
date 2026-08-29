import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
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

  it("sends an exact stale-form retry to persisted idempotency preflight before current-version validation", async () => {
    const settings = {
      findForOwner: vi.fn()
        .mockResolvedValueOnce({ id: "settings-1", version: 0, protectedSavingsHidden: false })
        .mockResolvedValueOnce({ id: "settings-1", version: 1, protectedSavingsHidden: true }),
      applyVisibility: vi.fn(),
      applyVisibilityRequest: vi.fn(),
    };
    const request = formData([["visibility", "HIDDEN"], ["expectedVersion", "0"], ["idempotencyKey", "hide-retry-1"]]);

    await setProtectedSavingsVisibilityAction(request, { authOwner: async () => owner, settings });
    await expect(setProtectedSavingsVisibilityAction(request, { authOwner: async () => owner, settings })).resolves.toBeUndefined();

    expect(settings.applyVisibilityRequest).toHaveBeenCalledTimes(2);
    expect(settings.applyVisibilityRequest).toHaveBeenNthCalledWith(1, { userId: owner, settingsId: "settings-1", visibility: "HIDDEN", expectedVersion: 0, idempotencyKey: "hide-retry-1" });
    expect(settings.applyVisibilityRequest).toHaveBeenNthCalledWith(2, { userId: owner, settingsId: "settings-1", visibility: "HIDDEN", expectedVersion: 0, idempotencyKey: "hide-retry-1" });
    expect(settings.applyVisibility).not.toHaveBeenCalled();
  });

  it("surfaces changed idempotency-key reuse as a 409 conflict", async () => {
    const settings = {
      findForOwner: vi.fn().mockResolvedValue({ id: "settings-1", version: 1, protectedSavingsHidden: true }),
      applyVisibility: vi.fn(),
      applyVisibilityRequest: vi.fn().mockRejectedValue(new RangeError("Settings idempotency key is already used for a different request")),
    };

    await expect(
      setProtectedSavingsVisibilityAction(
        formData([["visibility", "VISIBLE"], ["expectedVersion", "1"], ["idempotencyKey", "hide-retry-1"]]),
        { authOwner: async () => owner, settings },
      ),
    ).rejects.toMatchObject({ status: 409, code: "VERSION_MISMATCH" });
    expect(settings.applyVisibilityRequest).toHaveBeenCalledWith({ userId: owner, settingsId: "settings-1", visibility: "VISIBLE", expectedVersion: 1, idempotencyKey: "hide-retry-1" });
    expect(settings.applyVisibility).not.toHaveBeenCalled();
  });
});
