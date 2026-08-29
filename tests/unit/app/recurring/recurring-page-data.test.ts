import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const findMany = vi.fn();
vi.mock("../../../../src/lib/prisma.ts", () => ({
  getPrisma: () => ({ recurringExpense: { findMany } }),
}));

import { getRecurringPageData } from "../../../../src/lib/feature/page-data";

const ids = {
  expense: "11111111-1111-4111-8111-111111111111",
  today: "22222222-2222-4222-8222-222222222222",
  overdue: "33333333-3333-4333-8333-333333333333",
  partial: "44444444-4444-4444-8444-444444444444",
  future: "55555555-5555-4555-8555-555555555555",
  paid: "66666666-6666-4666-8666-666666666666",
} as const;

describe("recurring page data", () => {
  it("uses the Asia/Colombo local-day boundary, keeps actionable old residuals, and excludes them from upcoming totals", async () => {
    findMany.mockResolvedValueOnce([{
      id: ids.expense,
      categoryId: null,
      name: "Bills",
      amount: new Decimal("100.00"),
      priority: "ESSENTIAL",
      dueDay: 1,
      isEnabled: true,
      isOneOff: false,
      occurrences: [
        { id: ids.today, dueDate: new Date("2026-09-01T00:00:00.000Z"), amountDue: new Decimal("10.00"), amountPaid: new Decimal("0.00"), state: "PLANNED", version: 1 },
        { id: ids.overdue, dueDate: new Date("2026-08-20T00:00:00.000Z"), amountDue: new Decimal("20.00"), amountPaid: new Decimal("0.00"), state: "OVERDUE", version: 2 },
        { id: ids.partial, dueDate: new Date("2026-08-25T00:00:00.000Z"), amountDue: new Decimal("40.00"), amountPaid: new Decimal("10.00"), state: "PARTIAL", version: 3 },
        { id: ids.future, dueDate: new Date("2026-09-05T00:00:00.000Z"), amountDue: new Decimal("40.00"), amountPaid: new Decimal("0.00"), state: "OPEN", version: 4 },
        { id: ids.paid, dueDate: new Date("2026-08-10T00:00:00.000Z"), amountDue: new Decimal("50.00"), amountPaid: new Decimal("50.00"), state: "PAID", version: 5 },
      ],
    }]);

    const data = await getRecurringPageData("77777777-7777-4777-8777-777777777777", new Date("2026-08-31T18:31:00.000Z"));

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ include: { occurrences: expect.objectContaining({ where: expect.objectContaining({ OR: expect.arrayContaining([expect.objectContaining({ dueDate: { gte: new Date("2026-09-01T00:00:00.000Z") } })]) }) }) } }));
    expect(data.recurring[0]?.occurrences.map((occurrence) => occurrence.id)).toEqual([ids.overdue, ids.partial, ids.today, ids.future]);
    expect(data.next7Days).toBe("50.00");
    expect(data.next30Days).toBe("50.00");
  });
});
