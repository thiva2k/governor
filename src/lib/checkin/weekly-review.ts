import Decimal from "decimal.js";

import { MoneyValue } from "../domain/money";
import { formatLkr } from "../format";

export interface WeeklyReviewInput {
  readonly weekStart: string;
  readonly income: string;
  readonly spent: string;
  readonly categoryTotals: readonly {
    readonly name: string;
    readonly amount: string;
    readonly budgetLimit?: string;
  }[];
  readonly impulseAvoided: string;
  readonly checkins: { readonly completed: number; readonly planned: number };
}

export interface WeeklyReviewModel {
  readonly weekStart: string;
  readonly income: string;
  readonly spent: string;
  readonly saved: string;
  readonly categoryTotals: readonly { readonly name: string; readonly amount: string }[];
  readonly impulseAvoided: string;
  readonly adherencePercentage: string;
  readonly insights: readonly [string, string, string];
}

interface InsightCandidate {
  readonly priority: number;
  readonly material: Decimal;
  readonly key: string;
  readonly text: string;
}

function nonNegativeMoney(value: string, label: string): MoneyValue {
  const amount = MoneyValue.parse(value);
  if (amount.raw.startsWith("-")) throw new RangeError(`${label} must be non-negative`);
  return amount;
}

function assertInput(input: WeeklyReviewInput): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekStart)) throw new TypeError("Week start must be an ISO date");
  nonNegativeMoney(input.income, "Income");
  nonNegativeMoney(input.spent, "Spent");
  nonNegativeMoney(input.impulseAvoided, "Impulse avoided");
  if (!Number.isInteger(input.checkins.completed) || !Number.isInteger(input.checkins.planned) || input.checkins.completed < 0 || input.checkins.planned < 0 || input.checkins.completed > input.checkins.planned) {
    throw new RangeError("Check-in counts are invalid");
  }
  for (const category of input.categoryTotals) {
    if (category.name.trim().length === 0) throw new TypeError("Category name is required");
    nonNegativeMoney(category.amount, "Category amount");
    if (category.budgetLimit !== undefined) nonNegativeMoney(category.budgetLimit, "Budget limit");
  }
}

function amount(value: string): Decimal {
  return new Decimal(value);
}

function percent(completed: number, planned: number): string {
  return planned === 0 ? "0.00" : new Decimal(completed).dividedBy(planned).times(100).toFixed(2, Decimal.ROUND_HALF_UP);
}

function fallbacks(input: WeeklyReviewInput): readonly InsightCandidate[] {
  const categories = input.categoryTotals.length;
  return [
    { priority: 1, material: new Decimal(0), key: "recorded-income", text: input.income === "0.00" ? "No income was recorded this week." : `Recorded income was LKR ${input.income}.` },
    { priority: 1, material: new Decimal(0), key: "recorded-spending", text: input.spent === "0.00" ? "No spending was recorded this week." : `Recorded spending was LKR ${input.spent}.` },
    { priority: 1, material: new Decimal(0), key: "recorded-categories", text: categories === 0 ? "No category totals were recorded this week." : `${categories} category total${categories === 1 ? " was" : "s were"} recorded this week.` },
  ];
}

/** Builds the exactly-three insight contract from already-normalized trusted facts. */
export function buildWeeklyReview(input: WeeklyReviewInput): WeeklyReviewModel {
  assertInput(input);
  const income = nonNegativeMoney(input.income, "Income");
  const spent = nonNegativeMoney(input.spent, "Spent");
  const saved = income.subtract(spent);
  const adherencePercentage = percent(input.checkins.completed, input.checkins.planned);
  const categories = [...input.categoryTotals]
    .map((category) => ({ ...category, amount: nonNegativeMoney(category.amount, "Category amount").raw }))
    .sort((left, right) => left.name.localeCompare(right.name));
  const candidates: InsightCandidate[] = [];

  for (const category of categories) {
    if (category.budgetLimit === undefined) continue;
    const overage = amount(category.amount).minus(category.budgetLimit);
    if (overage.greaterThan(0)) {
      candidates.push({
        priority: 100,
        material: overage,
        key: `over-budget:${category.name}`,
        text: `${category.name} exceeded its ${formatLkr(MoneyValue.parse(category.budgetLimit).raw)} budget by ${formatLkr(overage.toFixed(2))}.`,
      });
    }
  }
  const largestCategory = [...categories].sort((left, right) => amount(right.amount).comparedTo(amount(left.amount)) || left.name.localeCompare(right.name))[0];
  if (largestCategory !== undefined && amount(largestCategory.amount).greaterThan(0)) {
    candidates.push({ priority: 90, material: amount(largestCategory.amount), key: "largest-category", text: `${largestCategory.name} used ${formatLkr(largestCategory.amount)} this week.` });
  }
  if (saved.raw.startsWith("-")) {
    candidates.push({ priority: 80, material: amount(saved.raw.slice(1)), key: "net", text: `Recorded spending exceeded income by ${formatLkr(saved.raw.slice(1))}.` });
  } else {
    candidates.push({ priority: 80, material: amount(saved.raw), key: "net", text: `${formatLkr(saved.raw)} remained after recorded spending.` });
  }
  if (input.impulseAvoided !== "0.00") {
    candidates.push({ priority: 70, material: amount(input.impulseAvoided), key: "impulse-avoided", text: `Impulse decisions avoided ${formatLkr(input.impulseAvoided)}.` });
  }
  if (input.checkins.planned > 0) {
    candidates.push({ priority: 60, material: new Decimal(input.checkins.completed), key: "adherence", text: `Plan adherence was ${adherencePercentage}% across recorded check-ins.` });
  }

  const selected: InsightCandidate[] = [];
  for (const candidate of [...candidates, ...fallbacks(input)].sort((left, right) => right.priority - left.priority || right.material.comparedTo(left.material) || left.key.localeCompare(right.key))) {
    if (selected.some((item) => item.key === candidate.key)) continue;
    selected.push(candidate);
    if (selected.length === 3) break;
  }

  return Object.freeze({
    weekStart: input.weekStart,
    income: income.raw,
    spent: spent.raw,
    saved: saved.raw,
    categoryTotals: Object.freeze(categories.map(({ name, amount: categoryAmount }) => Object.freeze({ name, amount: categoryAmount }))),
    impulseAvoided: nonNegativeMoney(input.impulseAvoided, "Impulse avoided").raw,
    adherencePercentage,
    insights: Object.freeze(selected.map((candidate) => candidate.text)) as WeeklyReviewModel["insights"],
  });
}
