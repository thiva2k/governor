import {
  calculateSafeToSpend,
  safeToSpendFingerprint,
  type SafeToSpendInput,
} from "../../domain/safe-to-spend";
import { MoneyValue } from "../../domain/money";

interface SourceSnapshot {
  readonly userId: string;
  readonly periodKey: string;
  readonly sourceVersion: number;
  readonly nextSalaryLocalDate: string;
}

interface CurrentMarker {
  readonly version: number;
  readonly userId: string;
  readonly periodKey: string;
  readonly sourceVersion: number;
  readonly resultFingerprint: string;
}

export interface SafeToSpendRecomputeCommand {
  readonly result: Record<keyof ReturnType<typeof calculateSafeToSpend>, string>;
  readonly marker: {
    readonly operation: "CREATE" | "UPDATE" | "NOOP";
    readonly userId: string;
    readonly periodKey: string;
    readonly version: number;
    readonly expectedVersion: number;
    readonly nextVersion: number;
    readonly sourceVersion: number;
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

function enumValue<T extends string>(value: unknown, label: string, allowed: readonly T[]): T {
  const candidate = string(value, label);
  if (!allowed.includes(candidate as T)) throw new TypeError(`${label} is invalid`);
  return candidate as T;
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
    userId: string(input.userId, "Snapshot user id"),
    periodKey: string(input.periodKey, "Snapshot period key"),
    sourceVersion: version(input.sourceVersion, "Snapshot source version"),
    nextSalaryLocalDate: string(input.nextSalaryLocalDate, "Snapshot next salary local date"),
  };
}

function marker(value: unknown): CurrentMarker | null {
  if (value === null || value === undefined) return null;
  const input = object(value, "Marker");
  return {
    version: version(input.version, "Marker version"),
    userId: string(input.userId, "Marker user id"),
    periodKey: string(input.periodKey, "Marker period key"),
    sourceVersion: version(input.sourceVersion, "Marker source version"),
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
      direction: enumValue(posting.direction, "Posting direction", ["DEBIT", "CREDIT"]),
      status: enumValue(posting.status, "Posting status", ["PENDING", "CLEARED", "FAILED", "CANCELLED"]),
      transactionState: enumValue(posting.transactionState, "Posting transaction state", ["PENDING", "POSTED", "VOIDED", "REVERSED", "AMENDED"]),
      ...(posting.transactionKind === undefined ? {} : { transactionKind: enumValue(posting.transactionKind, "Posting transaction kind", ["EXPENSE", "INCOME", "TRANSFER", "SAVINGS", "ADJUSTMENT"] as const) }),
    })),
    recurringOccurrences: values(input.recurringOccurrences, "Recurring occurrences").map((occurrence) => ({
      id: string(occurrence.id, "Recurring occurrence id"),
      priority: enumValue(occurrence.priority, "Recurring occurrence priority", ["ESSENTIAL", "IMPORTANT", "OPTIONAL"]),
      state: enumValue(occurrence.state, "Recurring occurrence state", ["PLANNED", "GENERATED", "DUE", "OPEN", "PARTIAL", "OVERDUE", "PAID", "SKIPPED", "CANCELLED"]),
      dueLocalDate: string(occurrence.dueLocalDate, "Recurring occurrence due local date"),
      remainingAmount: money(occurrence.remainingAmount, "Recurring occurrence remaining amount"),
    })),
    paydayAllocations: values(input.paydayAllocations, "Payday allocations").map((allocation) => ({
      id: string(allocation.id, "Payday allocation id"),
      state: enumValue(allocation.state, "Payday allocation state", ["PROPOSED", "CONFIRMED", "RESERVED", "PARTIALLY_CONSUMED", "CONSUMED", "CANCELLED", "REVERSED"]),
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
  const resultFingerprint = JSON.stringify({ userId: source.userId, periodKey: source.periodKey, sourceVersion: source.sourceVersion, calculation: safeToSpendFingerprint(domainInput, calculation) });
  if (currentMarker !== null && currentMarker.userId !== source.userId) throw new RangeError("Current marker user scope does not match snapshot");
  if (currentMarker !== null && currentMarker.periodKey !== source.periodKey) throw new RangeError("Current marker period scope does not match snapshot");
  if (currentMarker !== null && source.sourceVersion < currentMarker.sourceVersion) throw new RangeError("stale source version");
  if (currentMarker !== null && source.sourceVersion === currentMarker.sourceVersion && currentMarker.resultFingerprint !== resultFingerprint) {
    throw new RangeError("inconsistent snapshot for source version");
  }
  const operation = currentMarker === null ? "CREATE" : source.sourceVersion === currentMarker.sourceVersion ? "NOOP" : "UPDATE";
  const expectedVersion = currentMarker?.version ?? 0;
  const nextVersion = operation === "NOOP" ? expectedVersion : expectedVersion + 1;

  return Object.freeze({
    result,
    marker: Object.freeze({ operation, userId: source.userId, periodKey: source.periodKey, version: nextVersion, expectedVersion, nextVersion, sourceVersion: source.sourceVersion, resultFingerprint }),
  });
}
