import { describe, expect, it } from "vitest";
import { createBudgetStatusCommand } from "../../../../src/lib/app/budget/budget-service";
import { calculateBudgetSummary } from "../../../../src/lib/domain/budget";

const ids = { user: "11111111-1111-4111-8111-111111111111", other: "22222222-2222-4222-8222-222222222222", category: "33333333-3333-4333-8333-333333333333", otherCategory: "44444444-4444-4444-8444-444444444444", budget: "55555555-5555-4555-8555-555555555555", period: "66666666-6666-4666-8666-666666666666" } as const;
const request = { userId: ids.user, budgetId: ids.budget, requestedCategoryId: ids.category };
const trusted = { budget: { id: ids.budget, userId: ids.user, categoryId: ids.category, limitAmount: "100.00", isArchived: false }, period: { id: ids.period, budgetId: ids.budget, startDate: "2026-08-01", endDate: "2026-08-31", limitAmount: "100.00" }, postings: [{ id: "expense", userId: ids.user, categoryId: ids.category, effectiveDate: "2026-08-01", amount: "110.00", direction: "CREDIT" as const, status: "CLEARED" as const, reversed: false, transactionState: "POSTED" as const, transactionKind: "EXPENSE" as const }, { id: "refund", userId: ids.user, categoryId: ids.category, effectiveDate: "2026-08-02", amount: "10.00", direction: "DEBIT" as const, status: "CLEARED" as const, reversed: false, transactionState: "POSTED" as const, transactionKind: "EXPENSE" as const }] };

describe("budget state machine", () => {
  it("requires a separate request and trusted snapshot, preserves signed effects, and rejects forged scope", () => {
    expect(calculateBudgetSummary(request, trusted)).toEqual({ spent: "100.00", remaining: "0.00", overage: "0.00", percentage: "100.00" });
    expect(() => calculateBudgetSummary({ ...request, budgetId: ids.other }, trusted)).toThrow("budget");
    expect(() => calculateBudgetSummary({ ...request, requestedCategoryId: ids.otherCategory }, trusted)).toThrow("category");
    expect(() => (calculateBudgetSummary as (input: unknown) => unknown)({ userId: ids.user, requestedCategoryId: ids.category, budget: trusted.budget, period: trusted.period, postings: [] })).toThrow();
  });
  it("emits deterministic threshold descriptors without budget versions", () => {
    const command = createBudgetStatusCommand({ ...request, idempotencyPrefix: "budget:aug", previousSpent: "69.99" }, { ...trusted, postings: [{ ...trusted.postings[0], amount: "70.00" }] });
    expect(command).toMatchObject({ result: { spent: "70.00" }, outbox: [{ aggregateType: "BudgetPeriod", aggregateId: ids.period, idempotencyKey: "budget:aug:70" }] });
    expect(() => (createBudgetStatusCommand as (input: unknown) => unknown)({ userId: ids.user, requestedCategoryId: ids.category, budget: trusted.budget, period: trusted.period, postings: [], idempotencyPrefix: "legacy", previousSpent: "0.00" })).toThrow();
  });
});
