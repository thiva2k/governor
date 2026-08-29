import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { prisma } = vi.hoisted(() => ({
  prisma: {
    transaction: { findMany: vi.fn() },
    transactionPosting: { findMany: vi.fn() },
    impulsePurchase: { findMany: vi.fn() },
    financialCheckin: { count: vi.fn() },
    budget: { findMany: vi.fn() },
  },
}));

vi.mock("../../../src/lib/prisma", () => ({ getPrisma: () => prisma }));

import { getWeeklyReviewViewModel } from "../../../src/lib/checkin/weekly-review-service";

const money = (value: string) => ({ toFixed: () => value });
const now = new Date("2026-08-29T12:00:00.000Z");

describe("weekly review financial projection", () => {
  it("derives spent and category totals only from cleared posted expense spending credits", async () => {
    prisma.transaction.findMany.mockResolvedValue([{ kind: "INCOME", amount: money("80000.00") }]);
    prisma.transactionPosting.findMany.mockResolvedValue([
      { amount: money("6500.00"), category: { name: "Food Delivery" } },
      { amount: money("1.00"), category: null },
    ]);
    prisma.impulsePurchase.findMany.mockResolvedValue([]);
    prisma.financialCheckin.count.mockResolvedValue(0);
    prisma.budget.findMany.mockResolvedValue([{ category: { name: "Food Delivery" }, limitAmount: money("10000.00") }]);

    const result = await getWeeklyReviewViewModel("owner-1", now);

    expect(result).toMatchObject({ income: "80000.00", spent: "6501.00", categoryTotals: [{ name: "Food Delivery", amount: "6500.00" }] });
    expect(prisma.transactionPosting.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ direction: "CREDIT", status: "CLEARED", transaction: expect.objectContaining({ kind: "EXPENSE", state: "POSTED" }) }) }));
  });
});
