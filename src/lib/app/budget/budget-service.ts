import { z } from "zod";

import { calculateBudgetSummary } from "../../domain/budget";
import { MoneyValue } from "../../domain/money";
import { thresholdCrossings } from "./budget-state-machine";

const key = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/);
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);

export function createBudgetStatusCommand(input: unknown) {
  const command = z.object({
    userId: z.string().uuid(),
    requestedCategoryId: z.string().uuid(),
    budget: z.object({ id: z.string().uuid(), userId: z.string().uuid(), categoryId: z.string().uuid(), limitAmount: money, isArchived: z.boolean() }).strict(),
    period: z.object({ id: z.string().uuid(), budgetId: z.string().uuid(), startDate: z.iso.date(), endDate: z.iso.date(), limitAmount: money }).strict(),
    postings: z.array(z.object({ id: z.string().min(1), userId: z.string().uuid(), categoryId: z.string().uuid().nullable(), effectiveDate: z.iso.date(), amount: money, status: z.enum(["PENDING", "CLEARED", "FAILED", "CANCELLED"]), reversed: z.boolean(), transactionState: z.enum(["POSTED", "PENDING", "VOIDED", "REVERSED", "AMENDED"]), transactionKind: z.enum(["EXPENSE", "INCOME", "TRANSFER", "SAVINGS", "ADJUSTMENT"]) }).strict()),
    idempotencyPrefix: key,
    previousSpent: money,
  }).strict().parse(input);
  const result = calculateBudgetSummary({ userId: command.userId, requestedCategoryId: command.requestedCategoryId, budget: command.budget, period: command.period, postings: command.postings });
  const previousPercentage = MoneyValue.parse(command.previousSpent).percentOf(MoneyValue.parse(command.period.limitAmount));
  const outbox = thresholdCrossings(previousPercentage, result.percentage).map((threshold) => {
    const idempotencyKey = `${command.idempotencyPrefix}:${threshold.slice(0, -3)}`;
    const payload = Object.freeze({ threshold, spent: result.spent, percentage: result.percentage, budgetPeriodId: command.period.id });
    return Object.freeze({ userId: command.userId, type: "budget.threshold_crossed" as const, aggregateType: "BudgetPeriod" as const, aggregateId: command.period.id, state: "PENDING" as const, expectedState: null, version: 0, idempotencyKey, effectiveLocalDate: command.period.endDate, dueAt: null, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: idempotencyKey } });
  });
  return Object.freeze({ result, intervention: result.overage === "0.00" ? null : { overBudget: true as const, options: ["continue_anyway", "reduce_another_category", "use_next_month_allowance", "review_spending"] as const }, outbox: Object.freeze(outbox) });
}
