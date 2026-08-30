import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AddSheet } from "../../src/components/navigation/add-sheet";

describe("AddSheet", () => {
  it("offers four native keyboard-accessible actions with real destinations", () => {
    render(<AddSheet />);

    expect(screen.getByRole("heading", { name: "Add record" })).not.toBeNull();
    expect(screen.getByRole("link", { name: "Expense" }).getAttribute("href")).toBe("/transactions?kind=EXPENSE");
    expect(screen.getByRole("link", { name: "Income" }).getAttribute("href")).toBe("/transactions?kind=INCOME");
    expect(screen.getByRole("link", { name: "Impulse Purchase" }).getAttribute("href")).toBe("/impulse");
    expect(screen.getByRole("link", { name: "Transfer" }).getAttribute("href")).toBe("/transactions?kind=TRANSFER");
    expect(screen.getAllByText("↗")).toHaveLength(4);
    for (const mark of screen.getAllByText("↗")) {
      expect(mark.getAttribute("aria-hidden")).toBe("true");
    }
  });
});
