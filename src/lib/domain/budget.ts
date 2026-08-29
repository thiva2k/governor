import { z } from "zod";

import { MoneyValue } from "./money";
import { LocalDate } from "./time";

const id = z.string().uuid();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const requestSchema = z.object({ userId: id, budgetId: id, requestedCategoryId: id }).strict();
const posting = z.object({ id: z.string().min(1), userId: id, categoryId: id.nullable(), effectiveDate: z.iso.date(), amount: money, direction: z.enum(["DEBIT", "CREDIT"]), status: z.enum(["PENDING", "CLEARED", "FAILED", "CANCELLED"]), reversed: z.boolean(), transactionState: z.enum(["POSTED", "PENDING", "VOIDED", "REVERSED", "AMENDED"]), transactionKind: z.enum(["EXPENSE", "INCOME", "TRANSFER", "SAVINGS", "ADJUSTMENT"]) }).strict();
const trustedSchema = z.object({ budget: z.object({ id, userId: id, categoryId: id, limitAmount: money, isArchived: z.boolean() }).strict(), period: z.object({ id, budgetId: id, startDate: z.iso.date(), endDate: z.iso.date(), limitAmount: money }).strict(), postings: z.array(posting) }).strict();
export interface BudgetSummary { readonly spent: string; readonly remaining: string; readonly overage: string; readonly percentage: string }

export interface BudgetDisplay {
  readonly remaining: string;
  readonly overage: string;
  readonly percentage: string;
}

/** Serializes category budget presentation values with the same decimal rules as the budget engine. */
export function budgetDisplay(spent: string, limit: string): BudgetDisplay {
  const spentValue = MoneyValue.parse(spent);
  const limitValue = MoneyValue.parse(limit);
  const remaining = limitValue.subtract(spentValue);
  const overage = remaining.raw.startsWith("-")
    ? MoneyValue.parse("0.00").subtract(remaining).raw
    : "0.00";
  return Object.freeze({
    remaining: remaining.raw,
    overage,
    percentage: spentValue.percentOf(limitValue),
  });
}

export function calculateBudgetSummary(untrustedRequest: unknown, trustedSnapshot: unknown): BudgetSummary {
  const request = requestSchema.parse(untrustedRequest); const snapshot = trustedSchema.parse(trustedSnapshot);
  if (request.budgetId !== snapshot.budget.id) throw new RangeError("budget identity is invalid");
  if (request.userId !== snapshot.budget.userId) throw new RangeError("budget owner scope is invalid");
  if (request.requestedCategoryId !== snapshot.budget.categoryId) throw new RangeError("budget category scope is invalid");
  if (snapshot.budget.isArchived) throw new RangeError("archived budget cannot be evaluated");
  if (snapshot.period.budgetId !== snapshot.budget.id) throw new RangeError("budget period does not belong to budget");
  LocalDate.parse(snapshot.period.startDate); LocalDate.parse(snapshot.period.endDate);
  if (snapshot.period.startDate > snapshot.period.endDate) throw new RangeError("budget period date bounds are invalid");
  const limit = MoneyValue.parse(snapshot.period.limitAmount); if (limit.raw === "0.00") throw new RangeError("budget limit must be positive");
  if (MoneyValue.parse(snapshot.budget.limitAmount).raw === "0.00") throw new RangeError("budget limit must be positive");
  let spent = MoneyValue.parse("0.00");
  for (const item of snapshot.postings) {
    LocalDate.parse(item.effectiveDate);
    if (item.userId !== request.userId || item.categoryId !== snapshot.budget.categoryId || item.effectiveDate < snapshot.period.startDate || item.effectiveDate > snapshot.period.endDate || item.status !== "CLEARED" || item.reversed || item.transactionState !== "POSTED" || item.transactionKind !== "EXPENSE") continue;
    const amount = MoneyValue.parse(item.amount); spent = item.direction === "CREDIT" ? spent.add(amount) : spent.subtract(amount);
  }
  const remaining = limit.subtract(spent); const overage = remaining.raw.startsWith("-") ? MoneyValue.parse("0.00").subtract(remaining) : MoneyValue.parse("0.00");
  return Object.freeze({ spent: spent.raw, remaining: remaining.raw, overage: overage.raw, percentage: spent.percentOf(limit) });
}
