import { MoneyValue } from "./money";
import { LocalDate } from "./time";

export const recurringOccurrenceStates = ["PLANNED", "GENERATED", "DUE", "OPEN", "PAID", "PARTIAL", "OVERDUE", "SKIPPED", "CANCELLED"] as const;
export type RecurringOccurrenceState = (typeof recurringOccurrenceStates)[number];

export const recurringOccurrenceEvents = ["generate", "mark_due", "open", "record_partial", "record_paid", "mark_overdue", "skip", "cancel"] as const;
export type RecurringOccurrenceEvent = (typeof recurringOccurrenceEvents)[number];

const transitions: Readonly<Record<RecurringOccurrenceState, Readonly<Partial<Record<RecurringOccurrenceEvent, RecurringOccurrenceState>>>>> = {
  PLANNED: { generate: "GENERATED" },
  GENERATED: { mark_due: "DUE", mark_overdue: "OVERDUE", cancel: "CANCELLED" },
  DUE: { open: "OPEN", mark_overdue: "OVERDUE", cancel: "CANCELLED" },
  OPEN: { record_partial: "PARTIAL", record_paid: "PAID", mark_overdue: "OVERDUE", skip: "SKIPPED", cancel: "CANCELLED" },
  PARTIAL: { record_partial: "PARTIAL", record_paid: "PAID", cancel: "CANCELLED" },
  OVERDUE: { record_partial: "PARTIAL", record_paid: "PAID", cancel: "CANCELLED" },
  PAID: {},
  SKIPPED: {},
  CANCELLED: {},
};

export function transitionRecurringOccurrence(input: { readonly state: string; readonly event: string; readonly version: number; readonly expectedVersion: number }): { readonly state: RecurringOccurrenceState; readonly version: number } {
  if (!Number.isInteger(input.version) || input.version < 0 || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) throw new TypeError("Recurring occurrence versions must be non-negative integers");
  if (input.version !== input.expectedVersion) throw new RangeError("Recurring occurrence version is stale");
  const next = transitions[input.state as RecurringOccurrenceState]?.[input.event as RecurringOccurrenceEvent];
  if (next === undefined) throw new RangeError(`Recurring occurrence event ${input.event} is not allowed from ${input.state}`);
  return Object.freeze({ state: next, version: input.version + 1 });
}

export function calculateRecurringPayment(input: { readonly amountDue: string; readonly amountPaid: string; readonly nextState: string }): { readonly amountPaid: string; readonly residual: string } {
  const due = MoneyValue.parse(input.amountDue);
  const paid = MoneyValue.parse(input.amountPaid);
  if (due.raw.startsWith("-") || paid.raw.startsWith("-") || (!paid.subtract(due).raw.startsWith("-") && paid.raw !== due.raw)) throw new RangeError("Recurring payment must be between zero and amount due");
  const residual = due.subtract(paid);
  if (input.nextState === "PARTIAL" && (paid.raw === "0.00" || residual.raw === "0.00")) throw new RangeError("PARTIAL requires a positive non-zero residual payment");
  if (input.nextState === "PAID" && residual.raw !== "0.00") throw new RangeError("PAID requires the exact amount due");
  if (input.nextState !== "PARTIAL" && input.nextState !== "PAID") throw new RangeError("Payments require PARTIAL or PAID state");
  return Object.freeze({ amountPaid: paid.raw, residual: residual.raw });
}

export function dueDateForMonth(input: { readonly year: number; readonly month: number; readonly dueDay: number }): string {
  if (!Number.isInteger(input.year) || input.year < 1 || !Number.isInteger(input.month) || input.month < 1 || input.month > 12 || !Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) throw new RangeError("Recurring due day must be between 1 and 31 in a valid month");
  const lastDay = new Date(Date.UTC(input.year, input.month, 0)).getUTCDate();
  return LocalDate.parse(`${String(input.year).padStart(4, "0")}-${String(input.month).padStart(2, "0")}-${String(Math.min(input.dueDay, lastDay)).padStart(2, "0")}`).toString();
}
