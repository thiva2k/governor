import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, describe, expect, it } from "vitest";

import { PrismaClient } from "../../src/generated/prisma/client";
import { createWorkflowMutationService } from "../../src/lib/workflows/workflow-mutation-service";

const connectionString = process.env.AUTH_TEST_DATABASE_URL;
const prisma = connectionString ? new PrismaClient({ adapter: new PrismaPg({ connectionString }) }) : null;

afterAll(async () => {
  await prisma?.$disconnect();
});

describe.runIf(Boolean(prisma))("final financial workflow persistence", () => {
  it("atomically posts recurring payments and uses owner/version CAS for budget and payday workflow transitions", async () => {
    const owner = crypto.randomUUID();
    const categoryId = crypto.randomUUID();
    const budgetId = crypto.randomUUID();
    const expenseId = crypto.randomUUID();
    const occurrenceId = crypto.randomUUID();
    const spendingId = crypto.randomUUID();
    const clearingId = crypto.randomUUID();
    const cycleId = crypto.randomUUID();
    const service = createWorkflowMutationService(prisma!);

    try {
      await prisma!.user.create({ data: { id: owner, email: `workflow-${owner}@example.test` } });
      await prisma!.financialAccount.createMany({ data: [
        { id: spendingId, userId: owner, name: "Spending", accountType: "SPENDING", isSpendingAccount: true },
        { id: clearingId, userId: owner, name: "Clearing", accountType: "OTHER" },
      ] });
      await prisma!.category.create({ data: { id: categoryId, userId: owner, name: "Internet", kind: "ESSENTIAL" } });
      await prisma!.budget.create({ data: { id: budgetId, userId: owner, categoryId, name: "Internet", limitAmount: "2500.00", version: 0 } });
      await prisma!.recurringExpense.create({ data: { id: expenseId, userId: owner, categoryId, name: "Internet", amount: "2500.00", priority: "ESSENTIAL", dueDay: 29 } });
      await prisma!.recurringOccurrence.create({ data: { id: occurrenceId, recurringExpenseId: expenseId, dueDate: new Date("2026-08-29T00:00:00.000Z"), state: "OPEN", amountDue: "2500.00", amountPaid: "0.00", version: 0 } });
      await prisma!.paydayCycle.create({ data: { id: cycleId, userId: owner, state: "PROPOSED", incomeAmount: "80000.00", paydayDate: new Date("2026-08-29T00:00:00.000Z"), startDate: new Date("2026-08-29T00:00:00.000Z"), endDate: new Date("2026-09-28T00:00:00.000Z"), version: 1 } });

      await expect(service.updateBudgetLimit({ userId: owner, budgetId, limitAmount: "2600.00", expectedVersion: 0, idempotencyKey: `budget:${owner}:0` })).resolves.toBe("APPLIED");
      await expect(service.updateBudgetLimit({ userId: owner, budgetId, limitAmount: "2600.00", expectedVersion: 0, idempotencyKey: `budget:${owner}:0` })).resolves.toBe("IDEMPOTENT");
      await expect(service.updateBudgetLimit({ userId: owner, budgetId, limitAmount: "2700.00", expectedVersion: 0, idempotencyKey: `budget:${owner}:stale` })).rejects.toThrow("stale");
      expect(await prisma!.budget.findUniqueOrThrow({ where: { id: budgetId } })).toMatchObject({ limitAmount: expect.anything(), version: 1 });

      await expect(service.recordRecurringOccurrence({ userId: owner, occurrenceId, expectedVersion: 0, event: "record_paid", paymentAmount: "2500.00", idempotencyKey: `recurring:${owner}:paid` })).resolves.toBe("APPLIED");
      const occurrence = await prisma!.recurringOccurrence.findUniqueOrThrow({ where: { id: occurrenceId } });
      const payment = await prisma!.transaction.findFirstOrThrow({ where: { userId: owner, postings: { some: { recurringOccurrenceId: occurrenceId } } }, include: { postings: true } });
      expect(occurrence).toMatchObject({ state: "PAID", version: 1 });
      expect(payment).toMatchObject({ kind: "EXPENSE", state: "POSTED", source: "SYSTEM" });
      expect(payment.postings.map((posting) => `${posting.direction}:${posting.amount.toFixed(2)}`).sort()).toEqual(["CREDIT:2500.00", "DEBIT:2500.00"]);
      expect(payment.postings.every((posting) => posting.status === "CLEARED" && posting.recurringOccurrenceId === occurrenceId)).toBe(true);

      await expect(service.editPaydayAllocations({ userId: owner, cycleId, expectedVersion: 1, idempotencyKey: `payday:${owner}:edit`, allocations: [{ id: crypto.randomUUID(), name: "Rent", amount: "30000.00", isReserved: true }, { id: crypto.randomUUID(), name: "Food", amount: "10000.00", isReserved: false }] })).resolves.toBe("APPLIED");
      await expect(service.confirmPaydayAllocations({ userId: owner, cycleId, expectedVersion: 2, idempotencyKey: `payday:${owner}:confirm` })).resolves.toBe("APPLIED");
      await expect(service.advancePaydayCycle({ userId: owner, cycleId, expectedVersion: 3, event: "allocation_posted", idempotencyKey: `payday:${owner}:posted` })).resolves.toBe("APPLIED");
      await expect(service.advancePaydayCycle({ userId: owner, cycleId, expectedVersion: 4, event: "allocation_effective", idempotencyKey: `payday:${owner}:effective` })).resolves.toBe("APPLIED");
      expect(await prisma!.paydayCycle.findUniqueOrThrow({ where: { id: cycleId } })).toMatchObject({ state: "ACTIVE", version: 5 });
    } finally {
      await prisma!.$transaction([
        prisma!.transactionPosting.deleteMany({ where: { userId: owner } }),
        prisma!.transaction.deleteMany({ where: { userId: owner } }),
        prisma!.outboxEvent.deleteMany({ where: { userId: owner } }),
        prisma!.auditLog.deleteMany({ where: { userId: owner } }),
        prisma!.paydayAllocation.deleteMany({ where: { paydayCycleId: cycleId } }),
        prisma!.paydayCycle.deleteMany({ where: { userId: owner } }),
        prisma!.recurringOccurrence.deleteMany({ where: { recurringExpenseId: expenseId } }),
        prisma!.recurringExpense.deleteMany({ where: { userId: owner } }),
        prisma!.budget.deleteMany({ where: { userId: owner } }),
        prisma!.category.deleteMany({ where: { userId: owner } }),
        prisma!.financialAccount.deleteMany({ where: { userId: owner } }),
        prisma!.user.deleteMany({ where: { id: owner } }),
      ]);
    }
  });
});

describe.skipIf(Boolean(prisma))("final financial workflow persistence", () => {
  it("requires AUTH_TEST_DATABASE_URL for the disposable PostgreSQL persistence gate", () => {
    expect(connectionString).toBeDefined();
  });
});
