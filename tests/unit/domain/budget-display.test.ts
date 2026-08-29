import { describe, expect, it } from "vitest";

import { budgetDisplay } from "../../../src/lib/domain/budget";

describe("budgetDisplay", () => {
  it("keeps remaining, overage, and percentage exact around the budget boundary", () => {
    expect(budgetDisplay("9000.00", "18000.00")).toEqual({ remaining: "9000.00", overage: "0.00", percentage: "50.00" });
    expect(budgetDisplay("11240.00", "10000.00")).toEqual({ remaining: "-1240.00", overage: "1240.00", percentage: "112.40" });
  });
});
