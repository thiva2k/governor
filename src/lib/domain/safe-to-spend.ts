import { MoneyValue } from "./money";

export type SafeToSpendDirection = "DEBIT" | "CREDIT";
export type SafeToSpendPostingStatus = "PENDING" | "CLEARED" | "FAILED" | "CANCELLED";
export type SafeToSpendTransactionState = "PENDING" | "POSTED" | "VOIDED" | "REVERSED" | "AMENDED";
export type SafeToSpendTransactionKind = "EXPENSE" | "INCOME" | "TRANSFER" | "SAVINGS" | "ADJUSTMENT";
export type RecurringPriority = "ESSENTIAL" | "IMPORTANT" | "OPTIONAL";
export type RecurringOccurrenceState = "PLANNED" | "GENERATED" | "DUE" | "OPEN" | "PARTIAL" | "OVERDUE" | "PAID" | "SKIPPED" | "CANCELLED";
export type PaydayAllocationState = "PROPOSED" | "CONFIRMED" | "RESERVED" | "PARTIALLY_CONSUMED" | "CONSUMED" | "CANCELLED" | "REVERSED";

export interface SafeToSpendPosting {
  readonly id: string;
  readonly accountId: string;
  readonly isSpendingAccount: boolean;
  readonly amount: MoneyValue;
  readonly direction: SafeToSpendDirection;
  readonly status: SafeToSpendPostingStatus;
  readonly transactionState: SafeToSpendTransactionState;
  readonly transactionKind?: SafeToSpendTransactionKind;
}

export interface SafeToSpendRecurringOccurrence {
  readonly id: string;
  readonly priority: RecurringPriority;
  readonly state: RecurringOccurrenceState;
  readonly dueLocalDate: string;
  readonly remainingAmount: MoneyValue;
}

export interface SafeToSpendPaydayAllocation {
  readonly id: string;
  readonly state: PaydayAllocationState;
  readonly remainingAmount: MoneyValue;
  readonly representedByClearedPosting: boolean;
}

export interface SafeToSpendInput {
  readonly postings?: readonly SafeToSpendPosting[];
  readonly recurringOccurrences?: readonly SafeToSpendRecurringOccurrence[];
  readonly paydayAllocations?: readonly SafeToSpendPaydayAllocation[];
  readonly safetyBuffer?: MoneyValue;
  readonly discretionaryBudgetCeilings?: readonly MoneyValue[];
  readonly nextSalaryLocalDate: string;
}

export interface SafeToSpendCalculation {
  readonly clearedSpendingBalance: MoneyValue;
  readonly pendingSpendingTotal: MoneyValue;
  readonly recurringEncumbrances: MoneyValue;
  readonly reservationEncumbrances: MoneyValue;
  readonly safetyBufferEncumbrance: MoneyValue;
  readonly totalEncumbrances: MoneyValue;
  readonly safeToSpend: MoneyValue;
}

const zero = (): MoneyValue => MoneyValue.parse("0.00");
const isNegative = (amount: MoneyValue): boolean => amount.raw.startsWith("-") && amount.raw !== "-0.00";
const isUnpaidRecurringState = (state: RecurringOccurrenceState): boolean => !["PAID", "SKIPPED", "CANCELLED"].includes(state);
const isOpenAllocationState = (state: PaydayAllocationState): boolean => ["CONFIRMED", "RESERVED", "PARTIALLY_CONSUMED"].includes(state);

function assertNonNegative(amount: MoneyValue, label: string): void {
  if (isNegative(amount)) {
    throw new RangeError(`${label} must be non-negative`);
  }
}

function assertLocalDate(value: string, label: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) {
    throw new TypeError(`${label} must be a valid local date`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) {
    throw new TypeError(`${label} must be a valid local date`);
  }
}

function postingImpact(posting: SafeToSpendPosting): MoneyValue {
  return posting.direction === "DEBIT" ? posting.amount : zero().subtract(posting.amount);
}

function uniqueById<T extends { readonly id: string }>(items: readonly T[], label: string, canonical: (item: T) => string): readonly T[] {
  const seen = new Map<string, { readonly item: T; readonly canonical: string }>();
  for (const item of items) {
    const existing = seen.get(item.id);
    const serialized = canonical(item);
    if (existing !== undefined && existing.canonical !== serialized) {
      throw new RangeError(`Conflicting duplicate ${label}`);
    }
    if (existing === undefined) {
      seen.set(item.id, { item, canonical: serialized });
    }
  }
  return [...seen.values()].map(({ item }) => item);
}

function canonicalPosting(posting: SafeToSpendPosting): string {
  return JSON.stringify([posting.id, posting.accountId, posting.isSpendingAccount, posting.amount.raw, posting.direction, posting.status, posting.transactionState, posting.transactionKind ?? ""]);
}

function canonicalRecurring(occurrence: SafeToSpendRecurringOccurrence): string {
  return JSON.stringify([occurrence.id, occurrence.priority, occurrence.state, occurrence.dueLocalDate, occurrence.remainingAmount.raw]);
}

function canonicalAllocation(allocation: SafeToSpendPaydayAllocation): string {
  return JSON.stringify([allocation.id, allocation.state, allocation.remainingAmount.raw, allocation.representedByClearedPosting]);
}

function sortedCanonical<T>(items: readonly T[], canonical: (item: T) => string): readonly string[] {
  return items.map(canonical).sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
}

function normalized(input: SafeToSpendInput) {
  assertLocalDate(input.nextSalaryLocalDate, "Next salary local date");
  const postings = uniqueById(input.postings ?? [], "posting", canonicalPosting);
  const recurringOccurrences = uniqueById(input.recurringOccurrences ?? [], "recurring occurrence", canonicalRecurring);
  const paydayAllocations = uniqueById(input.paydayAllocations ?? [], "payday allocation", canonicalAllocation);
  const safetyBuffer = input.safetyBuffer ?? zero();
  assertNonNegative(safetyBuffer, "Safety buffer");

  for (const posting of postings) assertNonNegative(posting.amount, "Posting amount");
  for (const occurrence of recurringOccurrences) {
    assertLocalDate(occurrence.dueLocalDate, "Occurrence due local date");
    assertNonNegative(occurrence.remainingAmount, "Recurring remaining amount");
  }
  for (const allocation of paydayAllocations) assertNonNegative(allocation.remainingAmount, "Allocation remaining amount");
  for (const ceiling of input.discretionaryBudgetCeilings ?? []) assertNonNegative(ceiling, "Discretionary budget ceiling");

  return { postings, recurringOccurrences, paydayAllocations, safetyBuffer };
}

export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpendCalculation {
  const { postings, recurringOccurrences, paydayAllocations, safetyBuffer } = normalized(input);
  const activePosting = (posting: SafeToSpendPosting): boolean => posting.isSpendingAccount && posting.transactionState !== "VOIDED" && posting.transactionState !== "REVERSED";
  const clearedSpendingBalance = postings
    .filter((posting) => activePosting(posting) && posting.status === "CLEARED")
    .reduce((total, posting) => total.add(postingImpact(posting)), zero());
  const pendingSpendingTotal = postings
    .filter((posting) => activePosting(posting) && posting.status === "PENDING")
    .reduce((total, posting) => total.add(postingImpact(posting)), zero());
  const recurringEncumbrances = recurringOccurrences
    .filter((occurrence) => (occurrence.priority === "ESSENTIAL" || occurrence.priority === "IMPORTANT") && isUnpaidRecurringState(occurrence.state) && occurrence.remainingAmount.raw !== "0.00" && occurrence.dueLocalDate <= input.nextSalaryLocalDate)
    .reduce((total, occurrence) => total.add(occurrence.remainingAmount), zero());
  const reservationEncumbrances = paydayAllocations
    .filter((allocation) => isOpenAllocationState(allocation.state) && !allocation.representedByClearedPosting)
    .reduce((total, allocation) => total.add(allocation.remainingAmount), zero());
  const totalEncumbrances = recurringEncumbrances.add(reservationEncumbrances).add(safetyBuffer);

  return Object.freeze({
    clearedSpendingBalance,
    pendingSpendingTotal,
    recurringEncumbrances,
    reservationEncumbrances,
    safetyBufferEncumbrance: safetyBuffer,
    totalEncumbrances,
    safeToSpend: clearedSpendingBalance.subtract(totalEncumbrances),
  });
}

export function safeToSpendFingerprint(input: SafeToSpendInput, calculation: SafeToSpendCalculation): string {
  const data = normalized(input);
  return JSON.stringify({
    input: {
      nextSalary: input.nextSalaryLocalDate,
      postings: sortedCanonical(data.postings, canonicalPosting),
      recurringOccurrences: sortedCanonical(data.recurringOccurrences, canonicalRecurring),
      paydayAllocations: sortedCanonical(data.paydayAllocations, canonicalAllocation),
      safetyBuffer: data.safetyBuffer.raw,
      discretionaryBudgetCeilings: sortedCanonical(input.discretionaryBudgetCeilings ?? [], (amount) => amount.raw),
    },
    result: Object.fromEntries(Object.entries(calculation).map(([key, amount]) => [key, amount.raw])),
  });
}
