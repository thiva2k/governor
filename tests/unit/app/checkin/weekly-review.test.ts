import { describe, expect, it } from "vitest";

import { buildWeeklyReview } from "../../../../../src/lib/checkin/weekly-review";

describe("buildWeeklyReview", () => {
  it("returns exactly three deterministic, fact-backed insights for normal data", () => {
    const input = {
      weekStart: "2026-08-24",
      income: "50000.00",
      spent: "18000.00",
      categoryTotals: [
        { name: "Food Delivery", amount: "12000.00", budgetLimit: "10000.00" },
        { name: "Transport", amount: "6000.00", budgetLimit: "18000.00" },
      ],
      impulseAvoided: "4000.00",
      checkins: { completed: 5, planned: 7 },
    } as const;

    const review = buildWeeklyReview(input);

    expect(review.saved).toBe("32000.00");
    expect(review.insights).toHaveLength(3);
    expect(buildWeeklyReview(input).insights).toEqual(review.insights);
    expect(review.insights).toContain("Food Delivery exceeded its LKR 10,000.00 budget by LKR 2,000.00.");
  });

  it("keeps exactly three factual insights for empty and tied data", () => {
    const empty = buildWeeklyReview({
      weekStart: "2026-08-24",
      income: "0.00",
      spent: "0.00",
      categoryTotals: [],
      impulseAvoided: "0.00",
      checkins: { completed: 0, planned: 0 },
    });
    const tied = buildWeeklyReview({
      weekStart: "2026-08-24",
      income: "100.00",
      spent: "100.00",
      categoryTotals: [
        { name: "Transport", amount: "50.00", budgetLimit: "100.00" },
        { name: "Food Delivery", amount: "50.00", budgetLimit: "100.00" },
      ],
      impulseAvoided: "0.00",
      checkins: { completed: 0, planned: 0 },
    });

    expect(empty.insights).toHaveLength(3);
    expect(tied.insights).toHaveLength(3);
    expect(tied.insights).toEqual(buildWeeklyReview({
      weekStart: "2026-08-24",
      income: "100.00",
      spent: "100.00",
      categoryTotals: [
        { name: "Food Delivery", amount: "50.00", budgetLimit: "100.00" },
        { name: "Transport", amount: "50.00", budgetLimit: "100.00" },
      ],
      impulseAvoided: "0.00",
      checkins: { completed: 0, planned: 0 },
    }).insights);
  });
});
