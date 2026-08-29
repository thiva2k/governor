import { describe, expect, it } from "vitest";

import {
  calculateRecurringPayment,
  dueDateForMonth,
  transitionRecurringOccurrence,
} from "../../../../src/lib/domain/recurring";
import {
  createMonthEndRecurringCommand,
  createMonthlyGenerationCommand,
  createRecurringTransitionCommand,
} from "../../../../src/lib/app/recurring/recurring-service";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  expense: "33333333-3333-4333-8333-333333333333",
  occurrence: "44444444-4444-4444-8444-444444444444",
  nextOccurrence: "55555555-5555-4555-8555-555555555555",
} as const;

const expense = {
  id: ids.expense,
  userId: ids.owner,
  categoryId: null,
  name: "Rent",
  amount: "100.00",
  priority: "ESSENTIAL" as const,
  dueDay: 31,
  isEnabled: true,
  isOneOff: false,
};

const generated = {
  id: ids.occurrence,
  recurringExpenseId: ids.expense,
  dueDate: "2028-02-29",
  state: "GENERATED" as const,
  amountDue: "100.00",
  amountPaid: "0.00",
  version: 4,
};

describe("recurring occurrences", () => {
  it("requires positive incremental payment amounts and CASes the resulting paid total, state, and posting plan", () => {
    const open = { ...generated, state: "OPEN" as const, amountPaid: "30.00" };
    const partial = createRecurringTransitionCommand({ userId: ids.owner, idempotencyKey: "rent:partial:4", occurrence: open, expense, expectedVersion: 4, event: "record_partial", paymentAmount: "20.00" });
    expect(partial).toMatchObject({
      occurrence: { expectedState: "OPEN", nextState: "PARTIAL", amountPaid: "50.00", residual: "50.00", expectedVersion: 4, nextVersion: 5 },
      paymentEffect: { amount: "20.00", recurringOccurrenceId: ids.occurrence },
    });
    expect(JSON.stringify(partial)).not.toContain('"posting"');
    const paid = createRecurringTransitionCommand({ userId: ids.owner, idempotencyKey: "rent:paid:4", occurrence: open, expense, expectedVersion: 4, event: "record_paid", paymentAmount: "70.00" });
    expect(paid.occurrence).toMatchObject({ nextState: "PAID", amountPaid: "100.00", residual: "0.00" });
    for (const invalid of [
      { event: "record_partial", paymentAmount: "0.00" },
      { event: "record_partial", paymentAmount: "70.00" },
      { event: "record_paid", paymentAmount: "20.00" },
      { event: "record_paid", paymentAmount: "70.01" },
    ] as const) expect(() => createRecurringTransitionCommand({ userId: ids.owner, idempotencyKey: `rent:bad:${invalid.event}:${invalid.paymentAmount}`, occurrence: open, expense, expectedVersion: 4, ...invalid })).toThrow();
  });

  it("requires an owner-scoped occurrence snapshot and caller occurrence ID for one-off dedupe and last-day-only rollover", () => {
    const generation = {
      userId: ids.owner,
      idempotencyKey: "rent:2028-02",
      occurrenceId: ids.nextOccurrence,
      localMonth: "2028-02-01",
      snapshot: { expense, existingOccurrenceCount: 0, existingOccurrenceDueDates: [] },
    };
    const command = createMonthlyGenerationCommand(generation);
    expect(command).toMatchObject({ occurrence: { id: ids.nextOccurrence }, audit: { entityId: ids.nextOccurrence }, outbox: { aggregateId: ids.nextOccurrence } });
    expect(createMonthlyGenerationCommand({ ...generation, snapshot: { expense: { ...expense, isOneOff: true }, existingOccurrenceCount: 1, existingOccurrenceDueDates: ["2028-01-31"] } })).toEqual({ operation: "NOOP", reason: "one_off_already_generated" });
    expect(createMonthlyGenerationCommand({ ...generation, snapshot: { expense, existingOccurrenceCount: 1, existingOccurrenceDueDates: ["2028-02-29"] } })).toEqual({ operation: "NOOP", reason: "occurrence_exists" });
    for (const localDate of ["2028-02-01", "2028-02-28"]) expect(() => createMonthEndRecurringCommand({ userId: ids.owner, idempotencyKey: `rent:not-end:${localDate}`, localDate, expense, occurrence: generated, nextOccurrenceId: ids.nextOccurrence })).toThrow("last");
    expect(() => createMonthlyGenerationCommand({ ...generation, occurrenceId: "not-a-uuid" })).toThrow();
    expect(() => createMonthlyGenerationCommand({ userId: ids.owner, idempotencyKey: "legacy", localMonth: "2028-02-01", expense })).toThrow();
  });

  it("enforces the complete versioned lifecycle, terminal guards, exact residuals, and declarative financial corrections", () => {
    const cases = [
      ["PLANNED", "generate", "GENERATED"],
      ["GENERATED", "mark_due", "DUE"],
      ["DUE", "open", "OPEN"],
      ["OPEN", "record_partial", "PARTIAL"],
      ["OPEN", "record_paid", "PAID"],
      ["OPEN", "mark_overdue", "OVERDUE"],
      ["OPEN", "skip", "SKIPPED"],
      ["OPEN", "cancel", "CANCELLED"],
      ["PARTIAL", "record_partial", "PARTIAL"],
      ["PARTIAL", "record_paid", "PAID"],
      ["PARTIAL", "cancel", "CANCELLED"],
      ["OVERDUE", "record_partial", "PARTIAL"],
      ["OVERDUE", "record_paid", "PAID"],
      ["OVERDUE", "cancel", "CANCELLED"],
    ] as const;
    for (const [state, event, nextState] of cases) {
      expect(transitionRecurringOccurrence({ state, event, version: 7, expectedVersion: 7 })).toEqual({ state: nextState, version: 8 });
    }
    for (const terminal of ["PAID", "SKIPPED", "CANCELLED"] as const) {
      expect(() => transitionRecurringOccurrence({ state: terminal, event: "cancel", version: 7, expectedVersion: 7 })).toThrow("not allowed");
    }
    expect(() => transitionRecurringOccurrence({ state: "OPEN", event: "record_paid", version: 7, expectedVersion: 6 })).toThrow("stale");
    expect(calculateRecurringPayment({ amountDue: "100.00", amountPaid: "30.01", nextState: "PARTIAL" })).toEqual({ amountPaid: "30.01", residual: "69.99" });
    expect(calculateRecurringPayment({ amountDue: "100.00", amountPaid: "100.00", nextState: "PAID" })).toEqual({ amountPaid: "100.00", residual: "0.00" });
    for (const invalid of [
      { amountDue: "100.00", amountPaid: "0.00", nextState: "PARTIAL" },
      { amountDue: "100.00", amountPaid: "100.00", nextState: "PARTIAL" },
      { amountDue: "100.00", amountPaid: "99.99", nextState: "PAID" },
      { amountDue: "100.00", amountPaid: "100.01", nextState: "PAID" },
    ] as const) expect(() => calculateRecurringPayment(invalid)).toThrow();

    const command = createRecurringTransitionCommand({
      userId: ids.owner, idempotencyKey: "recurring:rent:pay:4", occurrence: generated,
      expense, expectedVersion: 4, event: "mark_due",
    });
    expect(command).toMatchObject({
      occurrence: { id: ids.occurrence, expectedState: "GENERATED", nextState: "DUE", expectedVersion: 4, nextVersion: 5, owner: { relation: "RecurringExpense.userId", userId: ids.owner } },
      audit: { userId: ids.owner, entityType: "RecurringOccurrence", entityId: ids.occurrence, action: "recurring.occurrence_transitioned" },
      outbox: { userId: ids.owner, aggregateType: "RecurringOccurrence", aggregateId: ids.occurrence, idempotencyKey: "recurring:rent:pay:4", idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: "recurring:rent:pay:4" } },
    });
    expect(command).toEqual(createRecurringTransitionCommand({ userId: ids.owner, idempotencyKey: "recurring:rent:pay:4", occurrence: generated, expense, expectedVersion: 4, event: "mark_due" }));
    expect(() => createRecurringTransitionCommand({ userId: ids.otherOwner, idempotencyKey: "cross-owner", occurrence: generated, expense, expectedVersion: 4, event: "mark_due" })).toThrow("owner");
  });

  it("generates real local month-end dates including leap days, skips disabled expenses, and makes one-offs non-rolling and retry-safe", () => {
    expect(dueDateForMonth({ year: 2028, month: 2, dueDay: 31 })).toBe("2028-02-29");
    expect(dueDateForMonth({ year: 2027, month: 2, dueDay: 29 })).toBe("2027-02-28");
    expect(dueDateForMonth({ year: 2026, month: 4, dueDay: 31 })).toBe("2026-04-30");
    for (const bad of ["2026-02-30", "2026-2-03", "2026-13-01"]) expect(() => createMonthlyGenerationCommand({ userId: ids.owner, idempotencyKey: "bad", occurrenceId: ids.nextOccurrence, localMonth: bad, snapshot: { expense, existingOccurrenceCount: 0, existingOccurrenceDueDates: [] } })).toThrow();

    const monthly = createMonthlyGenerationCommand({ userId: ids.owner, idempotencyKey: "recurring:rent:2028-02", occurrenceId: ids.nextOccurrence, localMonth: "2028-02-01", snapshot: { expense, existingOccurrenceCount: 0, existingOccurrenceDueDates: [] } });
    expect(monthly).toMatchObject({
      occurrence: { operation: "CREATE", recurringExpenseId: ids.expense, dueDate: "2028-02-29", amountDue: "100.00", amountPaid: "0.00", state: "GENERATED", unique: ["recurringExpenseId", "dueDate"] },
      audit: { userId: ids.owner, entityType: "RecurringOccurrence", action: "recurring.occurrence_generated" },
      outbox: { userId: ids.owner, idempotencyKey: "recurring:rent:2028-02", effectiveLocalDate: "2028-02-29" },
    });
    expect(monthly).toEqual(createMonthlyGenerationCommand({ userId: ids.owner, idempotencyKey: "recurring:rent:2028-02", occurrenceId: ids.nextOccurrence, localMonth: "2028-02-01", snapshot: { expense, existingOccurrenceCount: 0, existingOccurrenceDueDates: [] } }));
    expect(createMonthlyGenerationCommand({ userId: ids.owner, idempotencyKey: "disabled", occurrenceId: ids.nextOccurrence, localMonth: "2028-02-01", snapshot: { expense: { ...expense, isEnabled: false }, existingOccurrenceCount: 0, existingOccurrenceDueDates: [] } })).toEqual({ operation: "NOOP", reason: "expense_disabled" });

    const roll = createMonthEndRecurringCommand({ userId: ids.owner, idempotencyKey: "recurring:rent:month-end:2028-02", localDate: "2028-02-29", expense, occurrence: generated, nextOccurrenceId: ids.nextOccurrence });
    expect(roll).toMatchObject({
      overdue: { id: ids.occurrence, expectedState: "GENERATED", nextState: "OVERDUE", expectedVersion: 4, nextVersion: 5, owner: { relation: "RecurringExpense.userId", userId: ids.owner } },
      nextOccurrence: { operation: "CREATE", id: ids.nextOccurrence, recurringExpenseId: ids.expense, dueDate: "2028-03-31", unique: ["recurringExpenseId", "dueDate"] },
      audit: { userId: ids.owner, entityType: "RecurringOccurrence" },
      outbox: { idempotencyKey: "recurring:rent:month-end:2028-02" },
    });
    expect(createMonthEndRecurringCommand({ userId: ids.owner, idempotencyKey: "one-off", localDate: "2028-02-29", expense: { ...expense, isOneOff: true }, occurrence: generated, nextOccurrenceId: ids.nextOccurrence })).toMatchObject({ overdue: expect.any(Object), nextOccurrence: null });
    expect(() => createMonthEndRecurringCommand({ userId: ids.owner, idempotencyKey: "not-open", localDate: "2028-02-29", expense, occurrence: { ...generated, state: "PAID" }, nextOccurrenceId: ids.nextOccurrence })).toThrow("unresolved");
  });
});
