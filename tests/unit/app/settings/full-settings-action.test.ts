import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../src/lib/policy/server-action-auth.ts", () => ({ authorizeSessionOwner: vi.fn() }));

import { saveFinancialSettingsAction } from "../../../../src/app/(app)/settings/actions";

const owner = "11111111-2222-4333-8444-aaaaaaaaaaaa";

describe("financial settings action", () => {
  it("fails closed and rejects forged owner/default values", async () => {
    const settings = { save: vi.fn() };
    const form = new FormData();
    form.set("monthlyIncome", "80000.00"); form.set("safetyBuffer", "3000.00"); form.set("emergencyThreshold", "5000.00"); form.set("cooldownRules", "not-json"); form.set("expectedVersion", "0"); form.set("idempotencyKey", "settings-1"); form.set("ownerId", "forged");
    await expect(saveFinancialSettingsAction(form, { authOwner: async () => owner, settings })).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(settings.save).not.toHaveBeenCalled();
  });
});
