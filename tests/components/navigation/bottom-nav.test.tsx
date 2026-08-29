import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import BottomNav from "../../../src/components/navigation/bottom-nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/goals" }));

describe("BottomNav", () => {
  it("keeps all five primary destinations reachable with a prominent Add action", () => {
    render(<BottomNav />);

    expect(screen.getByRole("navigation", { name: "Primary navigation" })).not.toBeNull();
    for (const name of ["Home", "Transactions", "Goals", "More"]) {
      expect(screen.getByRole("link", { name })).not.toBeNull();
    }
    expect(screen.getByRole("link", { name: "Add transaction" }).getAttribute("href")).toBe("/add");
  });

  it("marks the current real route without changing the five-target contract", () => {
    render(<BottomNav />);

    expect(screen.getByRole("link", { name: "Goals" }).getAttribute("aria-current")).toBe("page");
  });
});
