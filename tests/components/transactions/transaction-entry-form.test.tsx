import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TransactionEntryForm } from "../../../src/components/transactions/transaction-entry-form";

describe("TransactionEntryForm", () => {
  afterEach(() => vi.useRealTimers());

  it("prefills a real requested kind and exposes the required transfer destination", () => {
    render(<TransactionEntryForm action={async () => ({ duplicate: false })} accounts={[{ id: "source", name: "Spending" }, { id: "target", name: "Savings" }]} categories={[]} initialKind="TRANSFER" />);

    expect((screen.getByLabelText("Type") as HTMLSelectElement).value).toBe("TRANSFER");
    expect(screen.getByLabelText("From account")).not.toBeNull();
    expect(screen.getByLabelText("To account")).not.toBeNull();
    expect(screen.getByLabelText("Merchant")).not.toBeNull();
    expect((screen.getByRole("button", { name: "Save transfer" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("uses Asia/Colombo's local calendar date for the default without hydration-sensitive UTC formatting", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-29T20:00:00.000Z"));
    render(<TransactionEntryForm action={async () => ({ duplicate: false })} accounts={[{ id: "source", name: "Spending" }]} categories={[]} initialKind="EXPENSE" />);

    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-08-30");
  });
});
