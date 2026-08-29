import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { prisma } = vi.hoisted(() => ({
  prisma: {
    userSettings: { findUnique: vi.fn() },
    budget: { findMany: vi.fn() },
    transactionPosting: { findMany: vi.fn() },
    recurringOccurrence: { findMany: vi.fn() },
    impulsePurchase: { findMany: vi.fn() },
    savingsGoal: { findFirst: vi.fn() },
    paydayCycle: { findFirst: vi.fn() },
  },
}));

vi.mock("../../../src/lib/prisma", () => ({ getPrisma: () => prisma }));

import { getDashboardViewModel } from "../../../src/lib/dashboard/dashboard-service";

const money = (value: string) => ({ toFixed: () => value });
const now = new Date("2026-08-29T12:00:00.000Z");

function givenDashboardData({
  budgets = [],
  postings = [],
  payday = null,
}: {
  readonly budgets?: readonly unknown[];
  readonly postings?: readonly unknown[];
  readonly payday?: unknown;
} = {}) {
  prisma.userSettings.findUnique.mockResolvedValue({ safetyBuffer: money("0.00"), protectedSavingsHidden: false });
  prisma.budget.findMany.mockResolvedValue(budgets);
  prisma.transactionPosting.findMany.mockResolvedValue(postings);
  prisma.recurringOccurrence.findMany.mockResolvedValue([]);
  prisma.impulsePurchase.findMany.mockResolvedValue([]);
  prisma.savingsGoal.findFirst.mockResolvedValue(null);
  prisma.paydayCycle.findFirst.mockResolvedValue(payday);
}

function spendingPosting({ id, category, amount }: { readonly id: string; readonly category: string; readonly amount: string }) {
  return {
    id,
    accountId: "spending-account",
    account: { isSpendingAccount: true },
    amount: money(amount),
    direction: "DEBIT",
    status: "CLEARED",
    effectiveDate: now,
    transaction: { state: "POSTED", kind: "INCOME" },
    category: { name: category },
  };
}

describe("dashboard financial projection", () => {
  it("subtracts confirmed reserved payday allocations that have no cleared representation", async () => {
    givenDashboardData({
      postings: [spendingPosting({ id: "salary", category: "Salary", amount: "1000.00" })],
      payday: {
        state: "CONFIRMED",
        endDate: new Date("2026-09-25T00:00:00.000Z"),
        allocations: [{ id: "exit-fund", amount: money("200.00"), isReserved: true, isRepresented: false }],
      },
    });

    const result = await getDashboardViewModel("owner-1", now);

    expect(result).toMatchObject({ kind: "ready", model: { safeToSpend: "800.00" } });
    expect(prisma.paydayCycle.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      include: {
        allocations: { select: { id: true, amount: true, isReserved: true, isRepresented: true } },
      },
    }));
  });

  it("chooses the greatest budget overage by Decimal value and then category name", async () => {
    givenDashboardData({
      budgets: [
        { id: "zebra", category: { name: "Zebra" }, limitAmount: money("10.00") },
        { id: "alpha", category: { name: "Alpha" }, limitAmount: money("10.00") },
        { id: "nine", category: { name: "Nine" }, limitAmount: money("10.00") },
      ],
      postings: [
        spendingPosting({ id: "zebra-spend", category: "Zebra", amount: "20.00" }),
        spendingPosting({ id: "alpha-spend", category: "Alpha", amount: "20.00" }),
        spendingPosting({ id: "nine-spend", category: "Nine", amount: "19.00" }),
      ],
    });

    const result = await getDashboardViewModel("owner-1", now);

    expect(result).toMatchObject({
      kind: "ready",
      model: { intervention: "Alpha is over its budget by LKR 10.00." },
    });
  });
});
