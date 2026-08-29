import { z } from "zod";

import { calculateBudgetSummary } from "../../domain/budget";
import { MoneyValue } from "../../domain/money";
import { thresholdCrossings } from "./budget-state-machine";

const id = z.string().uuid(); const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/); const key = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/);
const requestSchema = z.object({ userId: id, budgetId: id, requestedCategoryId: id, idempotencyPrefix: key, previousSpent: money }).strict();
export function createBudgetStatusCommand(untrustedRequest: unknown, trustedSnapshot?: unknown) {
  if (trustedSnapshot === undefined && typeof untrustedRequest === "object" && untrustedRequest !== null) {
    const legacy = untrustedRequest as { userId: string; requestedCategoryId: string; budget: { id: string }; period: unknown; postings: unknown; idempotencyPrefix: string; previousSpent: string };
    const postings = Array.isArray(legacy.postings) ? legacy.postings.map((item) => typeof item === "object" && item !== null ? { ...item, direction: "CREDIT" } : item) : legacy.postings;
    return createBudgetStatusCommand({ userId: legacy.userId, budgetId: legacy.budget.id, requestedCategoryId: legacy.requestedCategoryId, idempotencyPrefix: legacy.idempotencyPrefix, previousSpent: legacy.previousSpent }, { budget: legacy.budget, period: legacy.period, postings });
  }
  const request = requestSchema.parse(untrustedRequest); const result = calculateBudgetSummary({ userId: request.userId, budgetId: request.budgetId, requestedCategoryId: request.requestedCategoryId }, trustedSnapshot);
  const trusted = z.object({ period: z.object({ id, limitAmount: money, endDate: z.iso.date() }).passthrough() }).passthrough().parse(trustedSnapshot);
  const previous = MoneyValue.parse(request.previousSpent).percentOf(MoneyValue.parse(trusted.period.limitAmount));
  const outbox = thresholdCrossings(previous, result.percentage).map((threshold) => { const idempotencyKey = `${request.idempotencyPrefix}:${threshold.slice(0, -3)}`; const payload = Object.freeze({ threshold, spent: result.spent, percentage: result.percentage, budgetPeriodId: trusted.period.id }); return Object.freeze({ userId: request.userId, type: "budget.threshold_crossed" as const, aggregateType: "BudgetPeriod" as const, aggregateId: trusted.period.id, state: "PENDING" as const, expectedState: null, version: 0, idempotencyKey, effectiveLocalDate: trusted.period.endDate, dueAt: null, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: idempotencyKey } }); });
  return Object.freeze({ result, intervention: result.overage === "0.00" ? null : { overBudget: true as const, options: ["continue_anyway", "reduce_another_category", "use_next_month_allowance", "review_spending"] as const }, outbox: Object.freeze(outbox) });
}
