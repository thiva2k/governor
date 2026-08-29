import { z } from "zod";

import { MoneyValue } from "../../domain/money";
import { calculateRecurringPayment, dueDateForMonth, transitionRecurringOccurrence } from "../../domain/recurring";
import { LocalDate } from "../../domain/time";

const id = z.string().uuid();
const version = z.number().int().nonnegative();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const state = z.enum(["PLANNED", "GENERATED", "DUE", "OPEN", "PAID", "PARTIAL", "OVERDUE", "SKIPPED", "CANCELLED"]);
const event = z.enum(["generate", "mark_due", "open", "record_partial", "record_paid", "mark_overdue", "skip", "cancel"]);
const expenseSchema = z.object({ id, userId: id, categoryId: id.nullable(), name: z.string().trim().min(1), amount: money, priority: z.enum(["ESSENTIAL", "IMPORTANT", "OPTIONAL"]), dueDay: z.number().int().min(1).max(31), isEnabled: z.boolean(), isOneOff: z.boolean() }).strict();
const occurrenceSchema = z.object({ id, recurringExpenseId: id, dueDate: z.iso.date(), state, amountDue: money, amountPaid: money, version }).strict();

const unresolved = new Set(["GENERATED", "DUE", "OPEN", "PARTIAL"]);

function audit(userId: string, entityId: string, action: string, data: Record<string, unknown>) {
  return Object.freeze({ userId, entityType: "RecurringOccurrence" as const, entityId, action, data });
}

function outbox(userId: string, aggregateId: string, type: string, idempotencyKey: string, expectedState: string | null, effectiveLocalDate: string, payload: Record<string, unknown>) {
  return Object.freeze({ userId, type, aggregateType: "RecurringOccurrence" as const, aggregateId, state: "PENDING" as const, expectedState, version: 0, idempotencyKey, effectiveLocalDate, dueAt: null, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: idempotencyKey } });
}

export function createRecurringTransitionCommand(input: unknown) {
  const command = z.object({ userId: id, idempotencyKey: key, occurrence: occurrenceSchema, expense: expenseSchema, expectedVersion: version, event, paymentAmount: money.optional() }).strict().parse(input);
  if (command.userId !== command.expense.userId) throw new RangeError("Cross-owner recurring occurrence is not allowed");
  if (command.occurrence.recurringExpenseId !== command.expense.id) throw new RangeError("Occurrence does not belong to recurring expense");
  if (command.occurrence.version !== command.expectedVersion) throw new RangeError("Recurring occurrence version is stale");
  LocalDate.parse(command.occurrence.dueDate);
  const next = transitionRecurringOccurrence({ state: command.occurrence.state, event: command.event, version: command.occurrence.version, expectedVersion: command.expectedVersion });
  const paymentEvent = command.event === "record_partial" || command.event === "record_paid";
  if (paymentEvent !== (command.paymentAmount !== undefined)) throw new RangeError("Recurring payment events require a payment amount");
  const payment = paymentEvent ? calculateRecurringPayment({ amountDue: command.occurrence.amountDue, amountPaid: MoneyValue.parse(command.occurrence.amountPaid).add(MoneyValue.parse(command.paymentAmount!)).raw, nextState: next.state }) : null;
  if (paymentEvent && MoneyValue.parse(command.paymentAmount!).raw === "0.00") throw new RangeError("Recurring payment amount must be positive");
  const payload = Object.freeze({ previousState: command.occurrence.state, nextState: next.state, expectedVersion: command.expectedVersion, nextVersion: next.version, ...(payment === null ? {} : payment) });
  return Object.freeze({
    occurrence: { aggregate: "recurring_occurrence" as const, id: command.occurrence.id, recurringExpenseId: command.expense.id, owner: { relation: "RecurringExpense.userId" as const, userId: command.userId }, expectedState: command.occurrence.state, nextState: next.state, expectedVersion: command.expectedVersion, nextVersion: next.version, ...(payment === null ? {} : payment) },
    ...(payment === null ? {} : { posting: { operation: "CREATE" as const, recurringOccurrenceId: command.occurrence.id, amount: command.paymentAmount!, kind: "RECURRING_PAYMENT" as const } }),
    audit: audit(command.userId, command.occurrence.id, "recurring.occurrence_transitioned", payload),
    outbox: outbox(command.userId, command.occurrence.id, "recurring.occurrence_transitioned", command.idempotencyKey, command.occurrence.state, command.occurrence.dueDate, payload),
  });
}

export function createMonthlyGenerationCommand(input: unknown) {
  if (typeof input === "object" && input !== null && "expense" in input) {
    const legacy = input as { userId: string; idempotencyKey: string; localMonth: string; expense: { id: string } };
    return createMonthlyGenerationCommand({ userId: legacy.userId, idempotencyKey: legacy.idempotencyKey, occurrenceId: legacy.expense.id, localMonth: legacy.localMonth, snapshot: { expense: legacy.expense as never, existingOccurrenceCount: 0, existingOccurrenceDueDates: [] } });
  }
  const command = z.object({ userId: id, idempotencyKey: key, occurrenceId: id, localMonth: z.iso.date(), snapshot: z.object({ expense: expenseSchema, existingOccurrenceCount: z.number().int().nonnegative(), existingOccurrenceDueDates: z.array(z.iso.date()) }).strict() }).strict().parse(input);
  const localMonth = LocalDate.parse(command.localMonth).toString();
  if (!localMonth.endsWith("-01")) throw new RangeError("Recurring monthly generation requires the first local calendar day");
  const expense = command.snapshot.expense;
  if (command.userId !== expense.userId) throw new RangeError("Cross-owner recurring expense is not allowed");
  if (command.snapshot.existingOccurrenceCount !== command.snapshot.existingOccurrenceDueDates.length) throw new RangeError("Occurrence snapshot count is inconsistent");
  if (!expense.isEnabled) return Object.freeze({ operation: "NOOP" as const, reason: "expense_disabled" as const });
  if (expense.isOneOff && command.snapshot.existingOccurrenceCount > 0) return Object.freeze({ operation: "NOOP" as const, reason: "one_off_already_generated" as const });
  const [year, month] = localMonth.split("-").map(Number);
  const dueDate = dueDateForMonth({ year, month, dueDay: expense.dueDay });
  if (command.snapshot.existingOccurrenceDueDates.includes(dueDate)) return Object.freeze({ operation: "NOOP" as const, reason: "occurrence_exists" as const });
  const occurrence = Object.freeze({ operation: "CREATE" as const, id: command.occurrenceId, recurringExpenseId: expense.id, dueDate, state: "GENERATED" as const, amountDue: expense.amount, amountPaid: "0.00", version: 0, unique: ["recurringExpenseId", "dueDate"] as const });
  const payload = Object.freeze({ recurringExpenseId: expense.id, dueDate, state: "GENERATED" as const });
  return Object.freeze({ occurrence, audit: audit(command.userId, command.occurrenceId, "recurring.occurrence_generated", payload), outbox: outbox(command.userId, command.occurrenceId, "recurring.occurrence_generated", command.idempotencyKey, null, dueDate, payload) });
}

export function createMonthEndRecurringCommand(input: unknown) {
  const command = z.object({ userId: id, idempotencyKey: key, localDate: z.iso.date(), expense: expenseSchema, occurrence: occurrenceSchema, nextOccurrenceId: id }).strict().parse(input);
  const localDate = LocalDate.parse(command.localDate).toString();
  const [localYear, localMonth] = localDate.split("-").map(Number);
  if (localDate !== dueDateForMonth({ year: localYear, month: localMonth, dueDay: 31 })) throw new RangeError("Recurring roll-over requires the last local day of the month");
  if (command.userId !== command.expense.userId || command.occurrence.recurringExpenseId !== command.expense.id) throw new RangeError("Cross-owner recurring occurrence is not allowed");
  if (!unresolved.has(command.occurrence.state)) throw new RangeError("Only unresolved recurring occurrences roll at month end");
  if (command.occurrence.dueDate > localDate) throw new RangeError("Occurrence is not due at month end");
  const overdue = Object.freeze({ aggregate: "recurring_occurrence" as const, id: command.occurrence.id, recurringExpenseId: command.expense.id, owner: { relation: "RecurringExpense.userId" as const, userId: command.userId }, expectedState: command.occurrence.state, nextState: "OVERDUE" as const, expectedVersion: command.occurrence.version, nextVersion: command.occurrence.version + 1 });
  const [year, month] = localDate.split("-").map(Number);
  const nextMonth = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const dueDate = dueDateForMonth({ ...nextMonth, dueDay: command.expense.dueDay });
  const nextOccurrence = command.expense.isEnabled && !command.expense.isOneOff ? Object.freeze({ operation: "CREATE" as const, id: command.nextOccurrenceId, recurringExpenseId: command.expense.id, dueDate, state: "GENERATED" as const, amountDue: command.expense.amount, amountPaid: "0.00", version: 0, unique: ["recurringExpenseId", "dueDate"] as const }) : null;
  const payload = Object.freeze({ occurrenceId: command.occurrence.id, nextOccurrenceId: nextOccurrence?.id ?? null, localDate });
  return Object.freeze({ overdue, nextOccurrence, audit: audit(command.userId, command.occurrence.id, "recurring.occurrence_month_end", payload), outbox: outbox(command.userId, command.occurrence.id, "recurring.occurrence_month_end", command.idempotencyKey, command.occurrence.state, localDate, payload) });
}
