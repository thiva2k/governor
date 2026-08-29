import { describe, expect, it } from "vitest";

import { calculateBudgetSummary } from "../../../../src/lib/domain/budget";
import { createBudgetStatusCommand } from "../../../../src/lib/app/budget/budget-service";
import { budgetIntervention } from "../../../../src/lib/app/budget/budget-state-machine";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  category: "33333333-3333-4333-8333-333333333333",
  otherCategory: "44444444-4444-4444-8444-444444444444",
  budget: "55555555-5555-4555-8555-555555555555",
  period: "66666666-6666-4666-8666-666666666666",
} as const;

const snapshot = {
  userId: ids.owner,
  requestedCategoryId: ids.category,
  budget: { id: ids.budget, userId: ids.owner, categoryId: ids.category, limitAmount: "100.00", isArchived: false },
  period: { id: ids.period, budgetId: ids.budget, startDate: "2026-08-01", endDate: "2026-08-31", limitAmount: "100.00" },
};

describe("budget state machine", () => {
  it("accepts an untrusted identity request separately from its trusted owner-scoped snapshot and derives signed refund effects", () => {
    const request = { userId: ids.owner, budgetId: ids.budget, requestedCategoryId: ids.category };
    const trustedSnapshot = {
      budget: snapshot.budget,
      period: snapshot.period,
      postings: [
        { id: "expense-credit", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-02", amount: "80.00", direction: "CREDIT", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" },
        { id: "refund-debit", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-03", amount: "20.00", direction: "DEBIT", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" },
        { id: "other-category", userId: ids.owner, categoryId: ids.otherCategory, effectiveDate: "2026-08-03", amount: "99.00", direction: "CREDIT", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" },
      ],
    };
    expect(calculateBudgetSummary(request, trustedSnapshot)).toEqual({ spent: "60.00", remaining: "40.00", overage: "0.00", percentage: "60.00" });
    expect(() => calculateBudgetSummary({ ...request, budgetId: ids.otherOwner }, trustedSnapshot)).toThrow("budget");
    expect(() => calculateBudgetSummary({ ...request, requestedCategoryId: ids.otherCategory }, trustedSnapshot)).toThrow("category");
    expect(() => calculateBudgetSummary(request, { ...trustedSnapshot, period: { ...snapshot.period, budgetId: ids.otherOwner } })).toThrow("period");
    expect(() => calculateBudgetSummary(request, { ...trustedSnapshot, postings: [{ ...trustedSnapshot.postings[0], amount: "-1.00" }] })).toThrow();
    expect(() => calculateBudgetSummary({ userId: ids.owner, requestedCategoryId: ids.category, budget: snapshot.budget, period: snapshot.period, postings: [] })).toThrow();
    expect(() => createBudgetStatusCommand({ userId: ids.owner, requestedCategoryId: ids.category, budget: snapshot.budget, period: snapshot.period, postings: [], idempotencyPrefix: "legacy", previousSpent: "0.00" })).toThrow();
  });

  it("derives exact category spending only from cleared, posted, non-reversed expense postings and preserves negative remaining without safe-to-spend encumbrance", () => {
    const summary = calculateBudgetSummary({
      ...snapshot,
      postings: [
        { id: "a", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-01", amount: "60.01", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" },
        { id: "b", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-31", amount: "50.00", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" },
        { id: "pending", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-02", amount: "999.00", status: "PENDING", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" },
        { id: "reversed", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-02", amount: "999.00", status: "CLEARED", reversed: true, transactionState: "POSTED", transactionKind: "EXPENSE" },
        { id: "voided", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-02", amount: "999.00", status: "CLEARED", reversed: false, transactionState: "VOIDED", transactionKind: "EXPENSE" },
        { id: "transfer", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-02", amount: "999.00", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "TRANSFER" },
        { id: "other", userId: ids.owner, categoryId: ids.otherCategory, effectiveDate: "2026-08-02", amount: "999.00", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" },
      ],
    });
    expect(summary).toEqual({ spent: "110.01", remaining: "-10.01", overage: "10.01", percentage: "110.01" });
    expect(summary).not.toHaveProperty("safeToSpendEncumbrance");
    expect(budgetIntervention(summary)).toEqual({ overBudget: true, options: ["continue_anyway", "reduce_another_category", "use_next_month_allowance", "review_spending"] });
  });

  it("emits threshold outbox descriptors exactly once for 70, 85, and 100 crossings without invented Budget/BudgetPeriod versions", () => {
    const first = createBudgetStatusCommand({ ...snapshot, idempotencyPrefix: "budget:aug", previousSpent: "69.99", postings: [{ id: "cross", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-29", amount: "70.00", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" }] });
    expect(first).toMatchObject({
      result: { spent: "70.00", remaining: "30.00", overage: "0.00", percentage: "70.00" },
      outbox: [{ type: "budget.threshold_crossed", aggregateType: "BudgetPeriod", aggregateId: ids.period, idempotencyKey: "budget:aug:70", payload: { threshold: "70.00", spent: "70.00" }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: "budget:aug:70" } }],
    });
    expect(first).not.toHaveProperty("budget.version");
    expect(first).not.toHaveProperty("period.version");
    expect(createBudgetStatusCommand({ ...snapshot, idempotencyPrefix: "budget:aug", previousSpent: "70.00", postings: [{ id: "retry", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-29", amount: "70.00", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" }] }).outbox).toEqual([]);
    expect(createBudgetStatusCommand({ ...snapshot, idempotencyPrefix: "budget:aug", previousSpent: "84.99", postings: [{ id: "both", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-08-29", amount: "100.00", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" }] }).outbox.map((event) => event.payload.threshold)).toEqual(["85.00", "100.00"]);
  });

  it("fails closed for archived, cross-owner, cross-category, malformed, and invalid-period inputs", () => {
    const input = { ...snapshot, idempotencyPrefix: "budget:guards", previousSpent: "0.00", postings: [] };
    expect(() => calculateBudgetSummary({ ...input, budget: { ...snapshot.budget, isArchived: true } })).toThrow("archived");
    expect(() => calculateBudgetSummary({ ...input, budget: { ...snapshot.budget, userId: ids.otherOwner } })).toThrow("owner");
    expect(() => calculateBudgetSummary({ ...input, requestedCategoryId: ids.otherCategory })).toThrow("category");
    expect(() => calculateBudgetSummary({ ...input, period: { ...snapshot.period, budgetId: ids.otherOwner } })).toThrow("period");
    expect(() => calculateBudgetSummary({ ...input, budget: { ...snapshot.budget, limitAmount: "0.00" } })).toThrow("positive");
    expect(() => calculateBudgetSummary({ ...input, period: { ...snapshot.period, startDate: "2026-08-31", endDate: "2026-08-01" } })).toThrow("bounds");
    expect(() => calculateBudgetSummary({ ...input, postings: [{ id: "bad", userId: ids.owner, categoryId: ids.category, effectiveDate: "2026-02-30", amount: "NaN", status: "CLEARED", reversed: false, transactionState: "POSTED", transactionKind: "EXPENSE" }] })).toThrow();
  });
});
