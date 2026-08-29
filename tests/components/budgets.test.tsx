import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BudgetList } from "../../src/components/budgets/budget-list";

describe("BudgetList", () => {
  it("gives Food Delivery priority and states an overspend factually", () => {
    render(
      <BudgetList
        budgets={[
          { id: "food", name: "Food Delivery", limitAmount: "10000.00", spentAmount: "11240.00", priority: true },
          { id: "transport", name: "Transport", limitAmount: "18000.00", spentAmount: "9000.00", priority: false },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { name: "Food Delivery" })).not.toBeNull();
    expect(screen.getByText("Priority category")).not.toBeNull();
    expect(screen.getByText("Budget exceeded by LKR 1,240.00.")).not.toBeNull();
    expect(screen.getByText("LKR 11,240.00 of LKR 10,000.00")).not.toBeNull();
  });
});
