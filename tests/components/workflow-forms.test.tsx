import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  BudgetLimitForm,
  DailyCheckinForm,
  ImpulseCooldownForm,
  PaydayAllocationEditorForm,
  PaydayProposalForm,
  RecurringExpenseForm,
} from "../../src/components/workflows/workflow-forms";

describe("Task 16 workflow forms", () => {
  it("renders enabled owner-scoped mutation controls with the fields required for server validation", () => {
    const action = async () => {};
    render(
      <div>
        <BudgetLimitForm action={action} budgetId="budget-1" currentLimit="10000.00" version={7} />
        <ImpulseCooldownForm action={action} categories={[{ id: "category-1", name: "Food Delivery" }]} />
        <PaydayProposalForm action={action} />
        <PaydayAllocationEditorForm action={action} cycleId="cycle-1" version={3} allocations={[]} />
        <RecurringExpenseForm action={action} categories={[{ id: "category-1", name: "Food Delivery" }]} />
        <DailyCheckinForm action={action} />
      </div>,
    );

    expect((screen.getByRole("button", { name: "Save budget limit" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Start cooldown" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Propose salary plan" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Save allocation draft" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Save obligation" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Save check-in" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByLabelText("Reason if no")).not.toBeNull();
    expect(screen.getByDisplayValue("7")).not.toBeNull();
    expect(screen.getByLabelText("Allocation name 1")).not.toBeNull();
    expect(screen.getAllByLabelText("Idempotency key")).toHaveLength(6);
    expect(screen.queryByText(/write adapter is configured/i)).toBeNull();
  });
});
