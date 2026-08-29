import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../src/lib/policy/server-action-auth.ts", () => ({ authorizeSessionOwner: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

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

  it("forwards the editable monthly savings target as a distinct setting", async () => {
    const settings = { save: vi.fn().mockResolvedValue(undefined) };
    const form = new FormData();
    form.set("monthlyIncome", "80000.00");
    form.set("monthlySavingsTarget", "20000.00");
    form.set("safetyBuffer", "3000.00");
    form.set("emergencyThreshold", "5000.00");
    form.set("cooldownRules", JSON.stringify([{ minAmount: "0.00", maxAmount: null, waitMinutes: 30, maxExtensions: 0, optional: false }]));
    form.set("notificationPreferences", JSON.stringify({ dailySummary: true, weeklyReview: true, budgetInterventions: true }));
    form.set("expectedVersion", "0");
    form.set("idempotencyKey", "settings-savings-target-1");

    await expect(saveFinancialSettingsAction(form, { authOwner: async () => owner, settings })).resolves.toBeUndefined();
    expect(settings.save).toHaveBeenCalledWith(expect.objectContaining({ monthlySavingsTarget: "20000.00" }));
  });
});
