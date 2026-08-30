import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DashboardView } from "../../src/components/dashboard/dashboard-view";

describe("DashboardView", () => {
  it("labels negative safe-to-spend as derived availability, never a bank balance", () => {
    render(
      <DashboardView
        model={{
          todaySpent: "0.00",
          safeToSpend: "-1250.00",
          moneyAvoided: "0.00",
          upcoming: { next7Days: "0.00", next30Days: "0.00" },
          budgets: [],
          exitFund: { hidden: true, name: "Exit Fund", nextMilestone: "100000.00" },
          intervention: "Safe-to-spend is below zero by LKR 1,250.00.",
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "Safe to spend" })).not.toBeNull();
    expect(screen.getByRole("region", { name: "Safe to spend" }).className).toContain("dashboard-instrument");
    expect(screen.getByText("Derived availability until next salary")).not.toBeNull();
    expect(screen.getByText("LKR -1,250.00")).not.toBeNull();
    expect(screen.queryByText("20,000.00")).toBeNull();
    expect(screen.getByText("Protected balance is hidden")).not.toBeNull();
  });

  it("shows an accessible Exit Fund current/target progress relationship and next milestone", () => {
    render(
      <DashboardView
        model={{
          todaySpent: "0.00",
          safeToSpend: "42000.00",
          moneyAvoided: "6000.00",
          upcoming: { next7Days: "0.00", next30Days: "0.00" },
          budgets: [{ id: "food", name: "Food Delivery", limitAmount: "10000.00", spentAmount: "6500.00", priority: true, remaining: "3500.00", percentage: "65.00" }],
          exitFund: { hidden: false, name: "Exit Fund", currentAmount: "65000.00", targetAmount: "100000.00", progress: "65.00", nextMilestone: "100000.00" },
          intervention: null,
        }}
      />,
    );

    expect(screen.getByText("LKR 65,000.00 of LKR 100,000.00")).not.toBeNull();
    expect(screen.getByRole("progressbar", { name: "Exit Fund progress" }).getAttribute("aria-valuenow")).toBe("65");
    expect(screen.getByText("65.00% complete")).not.toBeNull();
    expect(screen.getByText("Next milestone: LKR 100,000.00")).not.toBeNull();
  });

  it("renders dashboard budget cards with exact pace and a calm overage decision set", () => {
    render(
      <DashboardView
        model={{
          todaySpent: "0.00",
          safeToSpend: "42000.00",
          moneyAvoided: "6000.00",
          upcoming: { next7Days: "0.00", next30Days: "0.00" },
          budgets: [{ id: "food", name: "Food Delivery", limitAmount: "10000.00", spentAmount: "11240.00", priority: true, remaining: "-1240.00", percentage: "112.40" }],
          exitFund: null,
          intervention: null,
        }}
      />,
    );

    expect(screen.getByText("LKR 11,240.00 / LKR 10,000.00")).not.toBeNull();
    expect(screen.getByText("112.40% consumed")).not.toBeNull();
    expect(screen.getByText("Budget exceeded by LKR 1,240.00.")).not.toBeNull();
    for (const option of ["Continue anyway", "Reduce another category", "Use next month's allowance", "Review spending"]) {
      expect(screen.getByRole("link", { name: option })).not.toBeNull();
    }
    expect(screen.getByText("Safe to spend")).not.toBeNull();
    expect(screen.getByText("MONEY YOU DIDN’T SPEND")).not.toBeNull();
    expect(screen.getByText("PRIORITY")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Pause an impulse purchase" }).className).toContain("impulse-action");
  });
});
