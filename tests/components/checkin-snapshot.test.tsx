import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CheckinSnapshot } from "../../src/components/checkin/checkin-snapshot";

describe("CheckinSnapshot", () => {
  it("shows today's exact spending, safe-to-spend, selected budgets, and visible savings", () => {
    render(
      <CheckinSnapshot
        model={{
          todaySpent: "12500.00",
          safeToSpend: "42000.00",
          budgets: [
            { name: "Food Delivery", spentAmount: "6500.00", limitAmount: "10000.00" },
            { name: "Transport", spentAmount: "3000.00", limitAmount: "18000.00" },
          ],
          exitFund: { name: "Exit Fund", currentAmount: "65000.00", targetAmount: "100000.00", progress: "65.00" },
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "Today's snapshot" })).not.toBeNull();
    expect(screen.getByText("LKR 12,500.00")).not.toBeNull();
    expect(screen.getByText("LKR 42,000.00")).not.toBeNull();
    expect(screen.getByText("Food Delivery: LKR 6,500.00 / LKR 10,000.00")).not.toBeNull();
    expect(screen.getByText("Transport: LKR 3,000.00 / LKR 18,000.00")).not.toBeNull();
    expect(screen.getByText(/Savings: Exit Fund:/)).not.toBeNull();
  });

  it("omits savings values when protected savings is hidden", () => {
    render(<CheckinSnapshot model={{ todaySpent: "0.00", safeToSpend: "0.00", budgets: [], exitFund: null }} />);

    expect(screen.queryByText(/Exit Fund/)).toBeNull();
    expect(screen.getByText("No savings snapshot is shown while protected savings is hidden.")).not.toBeNull();
  });
});
