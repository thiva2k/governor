import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TransactionEntryForm } from "../../../src/components/transactions/transaction-entry-form";

describe("TransactionEntryForm", () => {
  it("prefills a real requested kind and exposes the required transfer destination", () => {
    render(<TransactionEntryForm accounts={[{ id: "source", name: "Spending" }, { id: "target", name: "Savings" }]} categories={[]} initialKind="TRANSFER" />);

    expect(screen.getByLabelText("Type")).toHaveValue("TRANSFER");
    expect(screen.getByLabelText("From account")).not.toBeNull();
    expect(screen.getByLabelText("To account")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Save transfer" })).not.toBeDisabled();
  });
});
