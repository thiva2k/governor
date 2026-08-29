import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { prisma } = vi.hoisted(() => ({
  prisma: {
    budget: { findMany: vi.fn() },
    transactionPosting: { findMany: vi.fn() },
  },
}));

vi.mock("../../../src/lib/prisma", () => ({ getPrisma: () => prisma }));

import { getBudgetPageData } from "../../../src/lib/feature/page-data";

describe("budget page financial projection", () => {
  it("counts only cleared posted expense credits on the spending account", async () => {
    prisma.budget.findMany.mockResolvedValue([{ id: "budget", category: { name: "Food Delivery" }, limitAmount: new Decimal("10000.00"), version: 0 }]);
    prisma.transactionPosting.findMany.mockResolvedValue([{ amount: new Decimal("6500.00"), category: { name: "Food Delivery" } }]);

    const result = await getBudgetPageData("owner", new Date("2026-08-29T12:00:00.000Z"));

    expect(result).toMatchObject([{ name: "Food Delivery", spentAmount: "6500.00" }]);
    expect(prisma.transactionPosting.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ direction: "CREDIT", status: "CLEARED", transaction: { state: "POSTED", kind: "EXPENSE" }, account: { isSpendingAccount: true } }) }));
  });
});
