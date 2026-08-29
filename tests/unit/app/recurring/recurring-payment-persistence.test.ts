import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createWorkflowMutationService } from "../../../../src/lib/workflows/workflow-mutation-service";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  occurrence: "22222222-2222-4222-8222-222222222222",
  expense: "33333333-3333-4333-8333-333333333333",
  category: "44444444-4444-4444-8444-444444444444",
  spending: "55555555-5555-4555-8555-555555555555",
  clearing: "66666666-6666-4666-8666-666666666666",
} as const;

const decimal = (value: string) => ({ toFixed: () => value });

function transactionFixture() {
  const tx = {
    outboxEvent: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
    recurringOccurrence: {
      findFirst: vi.fn().mockResolvedValue({
        id: ids.occurrence,
        recurringExpenseId: ids.expense,
        dueDate: new Date("2026-08-29T00:00:00.000Z"),
        state: "OPEN",
        amountDue: decimal("100.00"),
        amountPaid: decimal("0.00"),
        version: 4,
        recurringExpense: {
          id: ids.expense,
          userId: ids.owner,
          categoryId: ids.category,
          name: "Internet",
          amount: decimal("100.00"),
          priority: "ESSENTIAL",
          dueDay: 29,
          isEnabled: true,
          isOneOff: false,
        },
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    financialAccount: {
      findMany: vi.fn().mockResolvedValue([
        { id: ids.spending, userId: ids.owner, isSpendingAccount: true, accountType: "SPENDING" },
        { id: ids.clearing, userId: ids.owner, isSpendingAccount: false, accountType: "OTHER" },
      ]),
    },
    category: { findFirst: vi.fn().mockResolvedValue({ id: ids.category }) },
    transaction: { create: vi.fn().mockResolvedValue({}) },
    transactionPosting: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  return tx;
}

describe("recurring payment persistence", () => {
  it.each([
    ["record_partial", "25.00", "PARTIAL"],
    ["record_paid", "100.00", "PAID"],
  ] as const)("turns %s into an owner-scoped posted expense and balanced cleared postings", async (event, paymentAmount, expectedState) => {
    const tx = transactionFixture();
    const service = createWorkflowMutationService({ $transaction: async (callback: (value: typeof tx) => unknown) => callback(tx) } as never);

    await expect(service.recordRecurringOccurrence({ userId: ids.owner, occurrenceId: ids.occurrence, expectedVersion: 4, event, paymentAmount, idempotencyKey: `recurring-payment:${event}` })).resolves.toBe("APPLIED");

    expect(tx.recurringOccurrence.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: ids.occurrence, version: 4 }),
      data: expect.objectContaining({ state: expectedState, version: 5 }),
    }));
    expect(tx.financialAccount.findMany).toHaveBeenCalledWith({ where: { userId: ids.owner, id: { in: [ids.spending, ids.clearing] } }, select: { id: true, userId: true, isSpendingAccount: true, accountType: true } });
    expect(tx.category.findFirst).toHaveBeenCalledWith({ where: { id: ids.category, userId: ids.owner, isArchived: false }, select: { id: true } });
    expect(tx.transaction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: ids.owner, kind: "EXPENSE", state: "POSTED", amount: paymentAmount, source: "SYSTEM" }) }));
    expect(tx.transactionPosting.createMany).toHaveBeenCalledWith({ data: expect.arrayContaining([
      expect.objectContaining({ userId: ids.owner, accountId: ids.spending, categoryId: ids.category, recurringOccurrenceId: ids.occurrence, amount: paymentAmount, direction: "DEBIT", status: "CLEARED", recurring: true, source: "SYSTEM" }),
      expect.objectContaining({ userId: ids.owner, accountId: ids.clearing, recurringOccurrenceId: ids.occurrence, amount: paymentAmount, direction: "CREDIT", status: "CLEARED", recurring: true, source: "SYSTEM" }),
    ]) });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(2);
    expect(tx.outboxEvent.create).toHaveBeenCalledTimes(2);
  });
});
