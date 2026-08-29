import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DashboardView } from "../../src/components/dashboard/dashboard-view";

describe("DashboardView", () => {
  it("labels negative safe-to-spend as derived availability, never a bank balance", () => {
    render(
      <DashboardView
        model={{
          safeToSpend: "-1250.00",
          moneyAvoided: "0.00",
          upcoming: { next7Days: "0.00", next30Days: "0.00" },
          budgets: [],
          exitFund: { hidden: true, name: "Exit Fund", progress: "0.00", nextMilestone: "100000.00" },
          intervention: "Safe-to-spend is below zero by LKR 1,250.00.",
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "Safe to spend" })).not.toBeNull();
    expect(screen.getByText("Derived availability until next salary")).not.toBeNull();
    expect(screen.getByText("LKR -1,250.00")).not.toBeNull();
    expect(screen.queryByText("20,000.00")).toBeNull();
    expect(screen.getByText("Protected balance is hidden")).not.toBeNull();
  });
});
