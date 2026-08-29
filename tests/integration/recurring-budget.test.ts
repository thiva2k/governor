import { describe, expect, it } from "vitest";

import { createBudgetStatusCommand } from "../../src/lib/app/budget/budget-service";
import { createMonthlyGenerationCommand } from "../../src/lib/app/recurring/recurring-service";

const ids = {
  user: "11111111-1111-4111-8111-111111111111",
  category: "22222222-2222-4222-8222-222222222222",
  expense: "33333333-3333-4333-8333-333333333333",
  occurrence: "44444444-4444-4444-8444-444444444444",
  budget: "55555555-5555-4555-8555-555555555555",
  period: "66666666-6666-4666-8666-666666666666",
} as const;

describe("recurring and budget executable descriptor contract", () => {
  it("uses schema-required create/audit/outbox fields and deterministic retry identities without adding columns", () => {
    const recurringInput = { userId: ids.user, idempotencyKey: "recurring:2028-02", occurrenceId: ids.occurrence, localMonth: "2028-02-01", snapshot: { expense: { id: ids.expense, userId: ids.user, categoryId: ids.category, name: "Rent", amount: "100.00", priority: "ESSENTIAL" as const, dueDay: 31, isEnabled: true, isOneOff: false }, existingOccurrenceCount: 0, existingOccurrenceDueDates: [] } };
    const recurring = createMonthlyGenerationCommand(recurringInput);
    expect(recurring).toEqual(createMonthlyGenerationCommand(recurringInput));
    expect(recurring).toMatchObject({ occurrence: { id: ids.occurrence, recurringExpenseId: ids.expense, dueDate: "2028-02-29", state: "GENERATED", amountDue: "100.00", amountPaid: "0.00", version: 0 }, audit: { userId: ids.user, entityType: "RecurringOccurrence", entityId: ids.occurrence, action: expect.any(String), data: expect.any(Object) }, outbox: { userId: ids.user, aggregateType: "RecurringOccurrence", aggregateId: ids.occurrence, state: "PENDING", version: 0, idempotencyKey: "recurring:2028-02", payload: expect.any(Object) } });

    const request = { userId: ids.user, budgetId: ids.budget, requestedCategoryId: ids.category, idempotencyPrefix: "budget:period", previousSpent: "69.99" };
    const trustedSnapshot = { budget: { id: ids.budget, userId: ids.user, categoryId: ids.category, limitAmount: "100.00", isArchived: false }, period: { id: ids.period, budgetId: ids.budget, startDate: "2028-02-01", endDate: "2028-02-29", limitAmount: "100.00" }, postings: [{ id: "posting", userId: ids.user, categoryId: ids.category, effectiveDate: "2028-02-29", amount: "70.00", direction: "CREDIT" as const, status: "CLEARED" as const, reversed: false, transactionState: "POSTED" as const, transactionKind: "EXPENSE" as const }] };
    const budget = createBudgetStatusCommand(request, trustedSnapshot);
    expect(budget).toEqual(createBudgetStatusCommand(request, trustedSnapshot));
    expect(budget.outbox[0]).toMatchObject({ userId: ids.user, aggregateType: "BudgetPeriod", aggregateId: ids.period, state: "PENDING", version: 0, expectedState: null, effectiveLocalDate: "2028-02-29", dueAt: null, payload: { threshold: "70.00" } });
  });
});
