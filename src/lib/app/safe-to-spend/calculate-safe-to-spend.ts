import {
  calculateSafeToSpend,
  safeToSpendFingerprint,
  type PaydayAllocationState,
  type RecurringOccurrenceState,
  type RecurringPriority,
  type SafeToSpendDirection,
  type SafeToSpendInput,
  type SafeToSpendPostingStatus,
  type SafeToSpendTransactionState,
} from "../../domain/safe-to-spend";
import { MoneyValue } from "../../domain/money";

interface SourceSnapshot {
  readonly ownerId: string;
  readonly periodId: string;
  readonly sourceVersion: string;
  readonly nextSalaryLocalDate: string;
}

interface CurrentMarker {
  readonly version: number;
  readonly sourceVersion: string;
  readonly resultFingerprint: string;
}

export interface SafeToSpendRecomputeCommand {
  readonly result: Record<keyof ReturnType<typeof calculateSafeToSpend>, string>;
  readonly marker: {
    readonly operation: "CREATE" | "UPDATE" | "NOOP";
    readonly ownerId: string;
    readonly periodId: string;
    readonly expectedVersion: number;
    readonly nextVersion: number;
    readonly sourceVersion: string;
    readonly resultFingerprint: string;
  };
}

type ObjectValue = Record<string, unknown>;

function object(value: unknown, label: string): ObjectValue {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  return value as ObjectValue;
}

function string(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) throw new TypeError(`${label} must be a non-empty string`);
  return value;
}

function boolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new TypeError(`${label} must be a boolean`);
  return value;
}

function version(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new TypeError(`${label} must be a non-negative safe integer`);
  return value;
}

function money(value: unknown, label: string): MoneyValue {
  try {
    return MoneyValue.parse(value);
  } catch (error) {
    throw error instanceof Error ? error : new TypeError(`${label} must be money`);
  }
}

function values(value: unknown, label: string): readonly ObjectValue[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new TypeError(`${label} must be an array`);
  return value.map((item, index) => object(item, `${label}[${index}]`));
}

function snapshot(value: unknown): SourceSnapshot {
  const input = object(value, "Snapshot");
  return {
    ownerId: string(input.ownerId, "Snapshot owner id"),
    periodId: string(input.periodId, "Snapshot period id"),
    sourceVersion: string(input.sourceVersion, "Snapshot source version"),
    nextSalaryLocalDate: string(input.nextSalaryLocalDate, "Snapshot next salary local date"),
  };
}

function marker(value: unknown): CurrentMarker | null {
  if (value === null || value === undefined) return null;
  const input = object(value, "Marker");
  return {
    version: version(input.version, "Marker version"),
    sourceVersion: string(input.sourceVersion, "Marker source version"),
    resultFingerprint: string(input.resultFingerprint, "Marker result fingerprint"),
  };
}

function toDomainInput(input: ObjectValue, source: SourceSnapshot): SafeToSpendInput {
  return {
    nextSalaryLocalDate: source.nextSalaryLocalDate,
    postings: values(input.postings, "Postings").map((posting) => ({
      id: string(posting.id, "Posting id"),
      accountId: string(posting.accountId, "Posting account id"),
      isSpendingAccount: boolean(posting.isSpendingAccount, "Posting spending account flag"),
      amount: money(posting.amount, "Posting amount"),
      direction: string(posting.direction, "Posting direction") as SafeToSpendDirection,
      status: string(posting.status, "Posting status") as SafeToSpendPostingStatus,
      transactionState: string(posting.transactionState, "Posting transaction state") as SafeToSpendTransactionState,
      ...(posting.transactionKind === undefined ? {} : { transactionKind: string(posting.transactionKind, "Posting transaction kind") }),
    })),
    recurringOccurrences: values(input.recurringOccurrences, "Recurring occurrences").map((occurrence) => ({
      id: string(occurrence.id, "Recurring occurrence id"),
      priority: string(occurrence.priority, "Recurring occurrence priority") as RecurringPriority,
      state: string(occurrence.state, "Recurring occurrence state") as RecurringOccurrenceState,
      dueLocalDate: string(occurrence.dueLocalDate, "Recurring occurrence due local date"),
      remainingAmount: money(occurrence.remainingAmount, "Recurring occurrence remaining amount"),
    })),
    paydayAllocations: values(input.paydayAllocations, "Payday allocations").map((allocation) => ({
      id: string(allocation.id, "Payday allocation id"),
      state: string(allocation.state, "Payday allocation state") as PaydayAllocationState,
      remainingAmount: money(allocation.remainingAmount, "Payday allocation remaining amount"),
      representedByClearedPosting: boolean(allocation.representedByClearedPosting, "Payday allocation represented flag"),
    })),
    safetyBuffer: input.safetyBuffer === undefined ? MoneyValue.parse("0.00") : money(input.safetyBuffer, "Safety buffer"),
    discretionaryBudgetCeilings: input.discretionaryBudgetCeilings === undefined
      ? []
      : (() => {
        if (!Array.isArray(input.discretionaryBudgetCeilings)) throw new TypeError("Discretionary budget ceilings must be an array");
        return input.discretionaryBudgetCeilings.map((ceiling) => money(ceiling, "Discretionary budget ceiling"));
      })(),
  };
}

function serialize(result: ReturnType<typeof calculateSafeToSpend>): SafeToSpendRecomputeCommand["result"] {
  return Object.fromEntries(Object.entries(result).map(([key, amount]) => [key, amount.raw])) as SafeToSpendRecomputeCommand["result"];
}

export function createSafeToSpendRecomputeCommand(value: unknown): SafeToSpendRecomputeCommand {
  const input = object(value, "Safe-to-spend recompute input");
  const source = snapshot(input.snapshot);
  const currentMarker = marker(input.marker);
  const domainInput = toDomainInput(input, source);
  const calculation = calculateSafeToSpend(domainInput);
  const result = serialize(calculation);
  const resultFingerprint = JSON.stringify({ ownerId: source.ownerId, periodId: source.periodId, sourceVersion: source.sourceVersion, calculation: safeToSpendFingerprint(domainInput, calculation) });
  const unchanged = currentMarker !== null && currentMarker.sourceVersion === source.sourceVersion && currentMarker.resultFingerprint === resultFingerprint;
  const operation = currentMarker === null ? "CREATE" : unchanged ? "NOOP" : "UPDATE";
  const expectedVersion = currentMarker?.version ?? 0;
  const nextVersion = operation === "NOOP" ? expectedVersion : expectedVersion + 1;

  return Object.freeze({
    result,
    marker: Object.freeze({ operation, ownerId: source.ownerId, periodId: source.periodId, expectedVersion, nextVersion, sourceVersion: source.sourceVersion, resultFingerprint }),
  });
}
