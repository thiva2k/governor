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
  goal = null,
  protectedSavingsHidden = false,
}: {
  readonly budgets?: readonly unknown[];
  readonly postings?: readonly unknown[];
  readonly payday?: unknown;
  readonly goal?: unknown;
  readonly protectedSavingsHidden?: boolean;
} = {}) {
  prisma.userSettings.findUnique.mockResolvedValue({ safetyBuffer: money("0.00"), protectedSavingsHidden });
  prisma.budget.findMany.mockResolvedValue(budgets);
  prisma.transactionPosting.findMany.mockResolvedValue(postings);
  prisma.recurringOccurrence.findMany.mockResolvedValue([]);
  prisma.impulsePurchase.findMany.mockResolvedValue([]);
  prisma.savingsGoal.findFirst.mockResolvedValue(goal);
  prisma.paydayCycle.findFirst.mockResolvedValue(payday);
}

function spendingPosting({ id, category, amount, kind = "INCOME", direction = "DEBIT", status = "CLEARED", state = "POSTED" }: { readonly id: string; readonly category: string; readonly amount: string; readonly kind?: string; readonly direction?: string; readonly status?: string; readonly state?: string }) {
  return {
    id,
    accountId: "spending-account",
    account: { isSpendingAccount: true },
    amount: money(amount),
    direction,
    status,
    effectiveDate: now,
    transaction: { state, kind },
    reversed: false,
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
        spendingPosting({ id: "zebra-spend", category: "Zebra", amount: "20.00", kind: "EXPENSE", direction: "CREDIT" }),
        spendingPosting({ id: "alpha-spend", category: "Alpha", amount: "20.00", kind: "EXPENSE", direction: "CREDIT" }),
        spendingPosting({ id: "nine-spend", category: "Nine", amount: "19.00", kind: "EXPENSE", direction: "CREDIT" }),
        spendingPosting({ id: "salary", category: "Salary", amount: "1000.00", kind: "INCOME", direction: "DEBIT" }),
      ],
    });

    const result = await getDashboardViewModel("owner-1", now);

    expect(result).toMatchObject({
      kind: "ready",
      model: { intervention: "Alpha is over its budget by LKR 10.00." },
    });
  });

  it("serializes exact dashboard budget pace, today's spend, and visible Exit Fund target", async () => {
    givenDashboardData({
      budgets: [{ id: "food", category: { name: "Food Delivery" }, limitAmount: money("10000.00") }],
      postings: [spendingPosting({ id: "food-spend", category: "Food Delivery", amount: "6500.00", kind: "EXPENSE", direction: "CREDIT" })],
      goal: { name: "Exit Fund", currentAmount: money("65000.00"), targetAmount: money("100000.00"), milestones: [{ amount: money("100000.00") }] },
    });

    const result = await getDashboardViewModel("owner-1", now);

    expect(result).toMatchObject({
      kind: "ready",
      model: {
        todaySpent: "6500.00",
        budgets: [{ spentAmount: "6500.00", limitAmount: "10000.00", remaining: "3500.00", percentage: "65.00" }],
        exitFund: { currentAmount: "65000.00", targetAmount: "100000.00", progress: "65.00" },
      },
    });
  });

  it("counts only cleared posted expense credits on the spending account for budgets and today spent", async () => {
    givenDashboardData({
      budgets: [{ id: "food", category: { name: "Food Delivery" }, limitAmount: money("10000.00") }],
      postings: [
        spendingPosting({ id: "expense", category: "Food Delivery", amount: "6500.00", kind: "EXPENSE", direction: "CREDIT" }),
        spendingPosting({ id: "income", category: "Salary", amount: "80000.00", kind: "INCOME", direction: "DEBIT" }),
        spendingPosting({ id: "transfer", category: "Transfer", amount: "2000.00", kind: "TRANSFER", direction: "CREDIT" }),
        spendingPosting({ id: "pending", category: "Food Delivery", amount: "300.00", kind: "EXPENSE", direction: "CREDIT", status: "PENDING" }),
        spendingPosting({ id: "voided", category: "Food Delivery", amount: "400.00", kind: "EXPENSE", direction: "CREDIT", state: "VOIDED" }),
      ],
    });

    const result = await getDashboardViewModel("owner-1", now);

    expect(result).toMatchObject({ kind: "ready", model: { todaySpent: "6500.00", budgets: [{ spentAmount: "6500.00" }] } });
  });

  it("omits every protected balance value when savings visibility is disabled", async () => {
    givenDashboardData({
      protectedSavingsHidden: true,
      goal: { name: "Exit Fund", currentAmount: money("65000.00"), targetAmount: money("100000.00"), milestones: [{ amount: money("100000.00") }] },
    });

    const result = await getDashboardViewModel("owner-1", now);

    expect(result).toMatchObject({ kind: "ready", model: { exitFund: { hidden: true, name: "Exit Fund", nextMilestone: "100000.00" } } });
    const exitFund = result.kind === "ready" ? result.model.exitFund : null;
    expect(exitFund && "currentAmount" in exitFund).toBe(false);
    expect(exitFund && "targetAmount" in exitFund).toBe(false);
    expect(exitFund && "progress" in exitFund).toBe(false);
  });
});
