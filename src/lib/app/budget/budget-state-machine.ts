import { MoneyValue } from "../../domain/money";

export function thresholdCrossings(previousPercentage: string, currentPercentage: string): readonly string[] {
  const previous = MoneyValue.parse(previousPercentage);
  const current = MoneyValue.parse(currentPercentage);
  const thresholds = ["70.00", "85.00", "100.00"] as const;
  return Object.freeze(thresholds.filter((threshold) => previous.subtract(MoneyValue.parse(threshold)).raw.startsWith("-") && !current.subtract(MoneyValue.parse(threshold)).raw.startsWith("-")));
}
