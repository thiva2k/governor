import { describe, expect, it } from "vitest";

import { createSafeToSpendRecomputeCommand } from "../../../src/lib/app/safe-to-spend/calculate-safe-to-spend";

const baseSnapshot = {
  userId: "user-1",
  periodKey: "payday-2026-08",
  sourceVersion: 1,
  nextSalaryLocalDate: "2026-09-25",
} as const;

function calculate(overrides: Record<string, unknown> = {}) {
  return createSafeToSpendRecomputeCommand({
    snapshot: baseSnapshot,
    marker: null,
    postings: [],
    recurringOccurrences: [],
    paydayAllocations: [],
    safetyBuffer: "0.00",
    ...overrides,
  });
}

describe("safe-to-spend recompute command", () => {
  it("derives the exact baseline from cleared spending postings and each open encumbrance", () => {
    const command = calculate({
      postings: [
        { id: "salary", accountId: "cash", isSpendingAccount: true, amount: "1000.00", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED", transactionKind: "INCOME" },
        { id: "groceries", accountId: "cash", isSpendingAccount: true, amount: "120.00", direction: "CREDIT", status: "CLEARED", transactionState: "POSTED", transactionKind: "EXPENSE" },
      ],
      recurringOccurrences: [
        { id: "rent", priority: "ESSENTIAL", state: "OPEN", dueLocalDate: "2026-09-01", remainingAmount: "300.00" },
        { id: "internet", priority: "IMPORTANT", state: "PARTIAL", dueLocalDate: "2026-09-20", remainingAmount: "40.00" },
      ],
      paydayAllocations: [
        { id: "allocation-savings", state: "RESERVED", remainingAmount: "200.00", representedByClearedPosting: false },
      ],
      safetyBuffer: "50.00",
    });

    expect(command.result).toEqual({
      clearedSpendingBalance: "880.00",
      pendingSpendingTotal: "0.00",
      recurringEncumbrances: "340.00",
      reservationEncumbrances: "200.00",
      safetyBufferEncumbrance: "50.00",
      totalEncumbrances: "590.00",
      safeToSpend: "290.00",
    });
  });

  it("keeps pending spending postings visible but out of cleared safe-to-spend", () => {
    const command = calculate({
      postings: [
        { id: "cleared", accountId: "cash", isSpendingAccount: true, amount: "100.00", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED" },
        { id: "pending-card", accountId: "cash", isSpendingAccount: true, amount: "12.34", direction: "CREDIT", status: "PENDING", transactionState: "POSTED" },
        { id: "pending-income", accountId: "cash", isSpendingAccount: true, amount: "2.34", direction: "DEBIT", status: "PENDING", transactionState: "POSTED" },
        { id: "voided", accountId: "cash", isSpendingAccount: true, amount: "999.99", direction: "DEBIT", status: "PENDING", transactionState: "VOIDED" },
      ],
    });

    expect(command.result.clearedSpendingBalance).toBe("100.00");
    expect(command.result.pendingSpendingTotal).toBe("-10.00");
    expect(command.result.safeToSpend).toBe("100.00");
  });

  it("includes a cleared transfer posting in the actual spending balance without KPI classification", () => {
    const command = calculate({
      postings: [
        { id: "transfer-out", accountId: "cash", isSpendingAccount: true, amount: "75.00", direction: "CREDIT", status: "CLEARED", transactionState: "POSTED", transactionKind: "TRANSFER" },
        { id: "other-account", accountId: "savings", isSpendingAccount: false, amount: "75.00", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED", transactionKind: "TRANSFER" },
      ],
    });

    expect(command.result.clearedSpendingBalance).toBe("-75.00");
    expect(command.result).not.toHaveProperty("income");
    expect(command.result).not.toHaveProperty("expense");
    expect(command.result).not.toHaveProperty("budgetUsage");
  });

  it("excludes optional or terminal obligations, after-payday items, represented reservations, and discretionary ceilings", () => {
    const command = calculate({
      recurringOccurrences: [
        { id: "optional", priority: "OPTIONAL", state: "OPEN", dueLocalDate: "2026-09-01", remainingAmount: "20.00" },
        { id: "paid", priority: "ESSENTIAL", state: "PAID", dueLocalDate: "2026-09-01", remainingAmount: "20.00" },
        { id: "cancelled", priority: "IMPORTANT", state: "CANCELLED", dueLocalDate: "2026-09-01", remainingAmount: "20.00" },
        { id: "skipped", priority: "IMPORTANT", state: "SKIPPED", dueLocalDate: "2026-09-01", remainingAmount: "20.00" },
        { id: "later", priority: "ESSENTIAL", state: "OPEN", dueLocalDate: "2026-09-26", remainingAmount: "20.00" },
      ],
      paydayAllocations: [
        { id: "proposed", state: "PROPOSED", remainingAmount: "30.00", representedByClearedPosting: false },
        { id: "consumed", state: "CONSUMED", remainingAmount: "30.00", representedByClearedPosting: false },
        { id: "represented", state: "RESERVED", remainingAmount: "30.00", representedByClearedPosting: true },
        { id: "empty", state: "PARTIALLY_CONSUMED", remainingAmount: "0.00", representedByClearedPosting: false },
      ],
      discretionaryBudgetCeilings: ["500.00", "99.99"],
      safetyBuffer: "0.00",
    });

    expect(command.result).toMatchObject({
      recurringEncumbrances: "0.00",
      reservationEncumbrances: "0.00",
      totalEncumbrances: "0.00",
      safeToSpend: "0.00",
    });
  });

  it("includes every unpaid nonterminal recurring state through and including the salary date", () => {
    const command = calculate({
      recurringOccurrences: [
        { id: "planned", priority: "ESSENTIAL", state: "PLANNED", dueLocalDate: "2026-09-01", remainingAmount: "1.00" },
        { id: "generated", priority: "IMPORTANT", state: "GENERATED", dueLocalDate: "2026-09-02", remainingAmount: "2.00" },
        { id: "salary-day", priority: "ESSENTIAL", state: "OPEN", dueLocalDate: "2026-09-25", remainingAmount: "3.00" },
        { id: "paid", priority: "ESSENTIAL", state: "PAID", dueLocalDate: "2026-09-01", remainingAmount: "20.00" },
        { id: "skipped", priority: "IMPORTANT", state: "SKIPPED", dueLocalDate: "2026-09-01", remainingAmount: "20.00" },
        { id: "cancelled", priority: "IMPORTANT", state: "CANCELLED", dueLocalDate: "2026-09-01", remainingAmount: "20.00" },
      ],
    });

    expect(command.result.recurringEncumbrances).toBe("6.00");
  });

  it("requires strict calendar local dates instead of normalized dates", () => {
    for (const nextSalaryLocalDate of ["2026-02-30", "2026-04-31", "2026-2-03", "2026-13-01"]) {
      expect(() => calculate({ snapshot: { ...baseSnapshot, nextSalaryLocalDate } })).toThrow("valid local date");
    }
    expect(calculate({
      recurringOccurrences: [{ id: "leap", priority: "ESSENTIAL", state: "OPEN", dueLocalDate: "2028-02-29", remainingAmount: "1.00" }],
      snapshot: { ...baseSnapshot, nextSalaryLocalDate: "2028-02-29" },
    }).result.recurringEncumbrances).toBe("1.00");
  });

  it("rejects invalid external enum values before calculation", () => {
    expect(() => calculate({ postings: [{ id: "direction", accountId: "cash", isSpendingAccount: true, amount: "1.00", direction: "SIDEWAYS", status: "CLEARED", transactionState: "POSTED" }] })).toThrow("Posting direction");
    expect(() => calculate({ postings: [{ id: "status", accountId: "cash", isSpendingAccount: true, amount: "1.00", direction: "DEBIT", status: "SETTLED", transactionState: "POSTED" }] })).toThrow("Posting status");
    expect(() => calculate({ postings: [{ id: "state", accountId: "cash", isSpendingAccount: true, amount: "1.00", direction: "DEBIT", status: "CLEARED", transactionState: "ARCHIVED" }] })).toThrow("Posting transaction state");
    expect(() => calculate({ postings: [{ id: "kind", accountId: "cash", isSpendingAccount: true, amount: "1.00", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED", transactionKind: "REFUND" }] })).toThrow("Posting transaction kind");
    expect(() => calculate({ recurringOccurrences: [{ id: "priority", priority: "CRITICAL", state: "OPEN", dueLocalDate: "2026-09-01", remainingAmount: "1.00" }] })).toThrow("Recurring occurrence priority");
    expect(() => calculate({ recurringOccurrences: [{ id: "recurring-state", priority: "ESSENTIAL", state: "HELD", dueLocalDate: "2026-09-01", remainingAmount: "1.00" }] })).toThrow("Recurring occurrence state");
    expect(() => calculate({ paydayAllocations: [{ id: "allocation-state", state: "HELD", remainingAmount: "1.00", representedByClearedPosting: false }] })).toThrow("Payday allocation state");
  });

  it("deduplicates identical recurring and reservation sources across repeated paths", () => {
    const recurring = { id: "rent", priority: "ESSENTIAL", state: "OPEN", dueLocalDate: "2026-09-01", remainingAmount: "300.00" } as const;
    const reservation = { id: "food", state: "CONFIRMED", remainingAmount: "25.00", representedByClearedPosting: false } as const;
    const command = calculate({
      recurringOccurrences: [recurring, recurring],
      paydayAllocations: [reservation, reservation],
      safetyBuffer: "10.00",
    });

    expect(command.result).toMatchObject({ recurringEncumbrances: "300.00", reservationEncumbrances: "25.00", totalEncumbrances: "335.00" });
  });

  it("fails closed for conflicting duplicate encumbrances", () => {
    expect(() => calculate({
      recurringOccurrences: [
        { id: "rent", priority: "ESSENTIAL", state: "OPEN", dueLocalDate: "2026-09-01", remainingAmount: "300.00" },
        { id: "rent", priority: "ESSENTIAL", state: "PARTIAL", dueLocalDate: "2026-09-01", remainingAmount: "200.00" },
      ],
    })).toThrow("Conflicting duplicate recurring occurrence");
    expect(() => calculate({
      paydayAllocations: [
        { id: "food", state: "RESERVED", remainingAmount: "25.00", representedByClearedPosting: false },
        { id: "food", state: "RESERVED", remainingAmount: "20.00", representedByClearedPosting: false },
      ],
    })).toThrow("Conflicting duplicate payday allocation");
  });

  it("preserves negative safe-to-spend and explicit zero components", () => {
    const command = calculate({
      postings: [{ id: "cash", accountId: "cash", isSpendingAccount: true, amount: "10.00", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED" }],
      recurringOccurrences: [],
      paydayAllocations: [],
      safetyBuffer: "15.00",
    });

    expect(command.result).toEqual({
      clearedSpendingBalance: "10.00",
      pendingSpendingTotal: "0.00",
      recurringEncumbrances: "0.00",
      reservationEncumbrances: "0.00",
      safetyBufferEncumbrance: "15.00",
      totalEncumbrances: "15.00",
      safeToSpend: "-5.00",
    });
  });

  it("retains decimal pennies and DECIMAL(14,2) bounds while rejecting malformed or negative encumbrances", () => {
    const command = calculate({
      postings: [{ id: "limit", accountId: "cash", isSpendingAccount: true, amount: "999999999999.99", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED" }],
      recurringOccurrences: [{ id: "penny", priority: "ESSENTIAL", state: "OPEN", dueLocalDate: "2026-09-01", remainingAmount: "0.01" }],
      paydayAllocations: [{ id: "pennies", state: "RESERVED", remainingAmount: "0.02", representedByClearedPosting: false }],
      safetyBuffer: "0.03",
    });
    expect(command.result.safeToSpend).toBe("999999999999.93");

    expect(() => calculate({ safetyBuffer: "-0.01" })).toThrow("must be non-negative");
    expect(() => calculate({ safetyBuffer: "ten" })).toThrow();
    expect(() => calculate({ safetyBuffer: "1000000000000.00" })).toThrow("DECIMAL(14,2)");
  });

  it("rejects current markers from a different user or period before a CAS decision", () => {
    const created = calculate();
    expect(() => calculate({ marker: { ...created.marker, userId: "user-2" } })).toThrow("marker user scope");
    expect(() => calculate({ marker: { ...created.marker, periodKey: "payday-2026-09" } })).toThrow("marker period scope");
  });

  it("emits deterministic CREATE, NOOP retry, and conservative versioned marker CAS descriptors", () => {
    const input = {
      snapshot: baseSnapshot,
      marker: null,
      postings: [{ id: "cash", accountId: "cash", isSpendingAccount: true, amount: "10.00", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED" }],
      recurringOccurrences: [],
      paydayAllocations: [],
      safetyBuffer: "0.00",
    };
    const created = createSafeToSpendRecomputeCommand(input);
    const retry = createSafeToSpendRecomputeCommand({ ...input, marker: created.marker });
    const inconsistent = {
      ...input,
      postings: [{ id: "cash", accountId: "cash", isSpendingAccount: true, amount: "11.00", direction: "DEBIT", status: "CLEARED", transactionState: "POSTED" }],
      marker: created.marker,
    };
    const updated = createSafeToSpendRecomputeCommand({
      ...input,
      snapshot: { ...baseSnapshot, sourceVersion: 2 },
      marker: created.marker,
    });

    expect(created.marker).toMatchObject({ operation: "CREATE", userId: "user-1", periodKey: "payday-2026-08", expectedVersion: 0, nextVersion: 1, sourceVersion: 1 });
    expect(retry).toEqual({ ...created, marker: { ...created.marker, operation: "NOOP", expectedVersion: 1, nextVersion: 1 } });
    expect(() => createSafeToSpendRecomputeCommand(inconsistent)).toThrow("inconsistent snapshot");
    expect(() => createSafeToSpendRecomputeCommand({
      ...input,
      snapshot: { ...baseSnapshot, sourceVersion: 0 },
      marker: created.marker,
    })).toThrow("stale source version");
    expect(updated.marker).toMatchObject({ operation: "UPDATE", expectedVersion: 1, nextVersion: 2, sourceVersion: 2 });
    expect(updated.marker.resultFingerprint).not.toBe(created.marker.resultFingerprint);
    expect(JSON.stringify(created)).not.toMatch(/createdAt|updatedAt|Date|random/i);
  });
});
