import { z } from "zod";

import { MoneyValue } from "./money";
import { LocalDate } from "./time";

const id = z.string().uuid();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const posting = z.object({ id: z.string().min(1), userId: id, categoryId: id.nullable(), effectiveDate: z.iso.date(), amount: money, status: z.enum(["PENDING", "CLEARED", "FAILED", "CANCELLED"]), reversed: z.boolean(), transactionState: z.enum(["POSTED", "PENDING", "VOIDED", "REVERSED", "AMENDED"]), transactionKind: z.enum(["EXPENSE", "INCOME", "TRANSFER", "SAVINGS", "ADJUSTMENT"]) }).strict();
const snapshot = z.object({
  userId: id,
  requestedCategoryId: id,
  budget: z.object({ id, userId: id, categoryId: id, limitAmount: money, isArchived: z.boolean() }).strict(),
  period: z.object({ id, budgetId: id, startDate: z.iso.date(), endDate: z.iso.date(), limitAmount: money }).strict(),
  postings: z.array(posting),
}).passthrough();

export interface BudgetSummary { readonly spent: string; readonly remaining: string; readonly overage: string; readonly percentage: string }

export function calculateBudgetSummary(input: unknown): BudgetSummary {
  const command = snapshot.parse(input);
  LocalDate.parse(command.period.startDate);
  LocalDate.parse(command.period.endDate);
  if (command.budget.userId !== command.userId) throw new RangeError("budget owner scope is invalid");
  if (command.requestedCategoryId !== command.budget.categoryId) throw new RangeError("budget category scope is invalid");
  if (command.budget.isArchived) throw new RangeError("archived budget cannot be evaluated");
  if (command.period.budgetId !== command.budget.id) throw new RangeError("budget period does not belong to budget");
  if (command.period.startDate > command.period.endDate) throw new RangeError("budget period date bounds are invalid");
  const limit = MoneyValue.parse(command.period.limitAmount);
  if (limit.raw.startsWith("-") || limit.raw === "0.00") throw new RangeError("budget limit must be positive");
  const ceiling = MoneyValue.parse(command.budget.limitAmount);
  if (ceiling.raw.startsWith("-") || ceiling.raw === "0.00") throw new RangeError("budget limit must be positive");
  let spent = MoneyValue.parse("0.00");
  for (const item of command.postings) {
    LocalDate.parse(item.effectiveDate);
    if (item.userId !== command.userId || item.categoryId !== command.budget.categoryId || item.effectiveDate < command.period.startDate || item.effectiveDate > command.period.endDate || item.status !== "CLEARED" || item.reversed || item.transactionState !== "POSTED" || item.transactionKind !== "EXPENSE") continue;
    spent = spent.add(MoneyValue.parse(item.amount));
  }
  const remaining = limit.subtract(spent);
  const overage = remaining.raw.startsWith("-") ? MoneyValue.parse("0.00").subtract(remaining) : MoneyValue.parse("0.00");
  return Object.freeze({ spent: spent.raw, remaining: remaining.raw, overage: overage.raw, percentage: spent.percentOf(limit) });
}
