import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  BudgetLimitForm,
  DailyCheckinForm,
  ImpulseCooldownForm,
  ImpulseDecisionForm,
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
    expect(screen.getByRole("group", { name: "Need or want?" })).not.toBeNull();
    expect(screen.getByLabelText("Need")).not.toBeNull();
    expect(screen.getByLabelText("Want")).not.toBeNull();
    expect(screen.getByLabelText("Not sure")).not.toBeNull();
    expect(screen.getByDisplayValue("7")).not.toBeNull();
    expect(screen.getByLabelText("Allocation name 1")).not.toBeNull();
    expect(screen.getAllByLabelText("Idempotency key")).toHaveLength(6);
    expect(screen.queryByText(/write adapter is configured/i)).toBeNull();
  });

  it("uses calm active-cooldown friction and direct decision labels", () => {
    const action = async () => {};
    render(<ImpulseDecisionForm action={action} impulseId="impulse-1" intent="WANT" canExtendWait={true} version={2} />);

    expect(screen.getByText("Do you still want this?")).not.toBeNull();
    expect(screen.getByText("Want")).not.toBeNull();
    expect(screen.getByRole("button", { name: "BUY" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "SKIP" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "EXTEND WAIT" })).not.toBeNull();
  });

  it("preserves BUY and SKIP while omitting a guaranteed-rejected extension", () => {
    const action = async () => {};
    render(<ImpulseDecisionForm action={action} impulseId="impulse-1" intent="NOT_SURE" canExtendWait={false} version={2} />);

    expect(screen.getByText("Not sure")).not.toBeNull();
    expect(screen.getByRole("button", { name: "BUY" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "SKIP" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "EXTEND WAIT" })).toBeNull();
    expect(screen.getByText("No further extension is available for this cooldown.")).not.toBeNull();
  });

  it("rotates its idempotency key only after a successful operation, retaining the exact key for a retry", async () => {
    const attemptedKeys: string[] = [];
    let attempts = 0;
    const action = vi.fn(async (formData: FormData) => {
      attemptedKeys.push(String(formData.get("idempotencyKey")));
      attempts += 1;
      if (attempts === 1) throw new Error("response was uncertain");
    });

    render(<BudgetLimitForm action={action} budgetId="budget-1" currentLimit="10000.00" version={7} />);

    const form = screen.getByRole("button", { name: "Save budget limit" }).closest("form");
    const keyInput = screen.getByLabelText("Idempotency key") as HTMLInputElement;
    const initialKey = keyInput.value;
    expect(form).not.toBeNull();

    fireEvent.submit(form!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(keyInput.value).toBe(initialKey);

    fireEvent.submit(form!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(attemptedKeys).toEqual([initialKey, initialKey]);
    await waitFor(() => expect(keyInput.value).not.toBe(initialKey));
    const nextKey = keyInput.value;

    fireEvent.submit(form!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(3));
    expect(attemptedKeys).toEqual([initialKey, initialKey, nextKey]);
  });

  it("keeps the key and exposes a safe accessible error when a workflow action is rejected", async () => {
    const attemptedKeys: string[] = [];
    let attempts = 0;
    const action = vi.fn(async (formData: FormData) => {
      attemptedKeys.push(String(formData.get("idempotencyKey")));
      attempts += 1;
      if (attempts === 1) {
        throw { code: "VERSION_MISMATCH", message: "account balance 999999999999.99 changed before this update" };
      }
    });

    render(<BudgetLimitForm action={action} budgetId="budget-1" currentLimit="10000.00" version={7} />);

    const form = screen.getByRole("button", { name: "Save budget limit" }).closest("form");
    const keyInput = screen.getByLabelText("Idempotency key") as HTMLInputElement;
    const initialKey = keyInput.value;
    expect(form).not.toBeNull();

    fireEvent.submit(form!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(keyInput.value).toBe(initialKey);
    expect(screen.getByRole("alert").textContent).toMatch(/version_mismatch/i);
    expect(screen.getByRole("alert").textContent).toMatch(/changed before/i);
    expect(screen.getByRole("alert").textContent).not.toMatch(/999999999999/);

    fireEvent.submit(form!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(attemptedKeys).toEqual([initialKey, initialKey]);
    await waitFor(() => expect(keyInput.value).not.toBe(initialKey));
  });

  it("uses a bounded generic code for an unexpected server failure", async () => {
    const action = vi.fn(async () => {
      throw new Error("database password and account balance 999999999999.99 leaked");
    });

    render(<BudgetLimitForm action={action} budgetId="budget-1" currentLimit="10000.00" version={7} />);
    const form = screen.getByRole("button", { name: "Save budget limit" }).closest("form");

    fireEvent.submit(form!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/unknown_error/i);
    expect(alert.textContent).toMatch(/could not confirm this change/i);
    expect(alert.textContent).not.toMatch(/database password|999999999999/);
  });
});
