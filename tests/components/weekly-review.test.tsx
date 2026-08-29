import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WeeklyReviewView } from "../../src/components/weekly-review/weekly-review-view";

describe("WeeklyReviewView", () => {
  it("renders exact totals and three supported insights rather than a placeholder card", () => {
    render(
      <WeeklyReviewView
        review={{
          weekStart: "2026-08-24",
          income: "50000.00",
          spent: "18000.00",
          saved: "32000.00",
          impulseAvoided: "4000.00",
          adherencePercentage: "71.43",
          categoryTotals: [{ name: "Food Delivery", amount: "12000.00" }],
          insights: [
            "Food Delivery used LKR 12,000.00 this week.",
            "LKR 32,000.00 remained after recorded spending.",
            "Plan adherence was 71.43% across recorded check-ins.",
          ],
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "Weekly review" })).not.toBeNull();
    expect(screen.getByText("LKR 50,000.00")).not.toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("Food Delivery used LKR 12,000.00 this week.")).not.toBeNull();
  });
});
