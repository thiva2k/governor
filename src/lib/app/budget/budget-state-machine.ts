import type { BudgetSummary } from "../../domain/budget";
import { MoneyValue } from "../../domain/money";

export function budgetIntervention(summary: BudgetSummary): { readonly overBudget: boolean; readonly options: readonly ["continue_anyway", "reduce_another_category", "use_next_month_allowance", "review_spending"] } {
  return Object.freeze({ overBudget: summary.overage !== "0.00", options: ["continue_anyway", "reduce_another_category", "use_next_month_allowance", "review_spending"] as const });
}

export function thresholdCrossings(previousPercentage: string, currentPercentage: string): readonly string[] {
  const previous = MoneyValue.parse(previousPercentage);
  const current = MoneyValue.parse(currentPercentage);
  const thresholds = ["70.00", "85.00", "100.00"] as const;
  return Object.freeze(thresholds.filter((threshold) => previous.subtract(MoneyValue.parse(threshold)).raw.startsWith("-") && !current.subtract(MoneyValue.parse(threshold)).raw.startsWith("-")));
}
