import { MoneyValue } from "../domain/money";
import { Instant, LocalDate } from "../domain/time";

export const BANK_PROVIDER_IDS = [
  "MANUAL",
  "NATIONS_TRUST",
  "HNB",
  "COMMERCIAL_BANK",
] as const;

export type BankProviderId = (typeof BANK_PROVIDER_IDS)[number];
export type BankAccountType = "SPENDING" | "SAVINGS" | "CASH" | "CREDIT" | "OTHER";
export type BankSyncStatus = "MANUAL" | "ACTIVE" | "ERROR" | "DISCONNECTED";
export type SafeJsonValue = string | number | boolean | null | readonly SafeJsonValue[] | SafeJsonObject;
export interface SafeJsonObject {
  readonly [key: string]: SafeJsonValue;
}

export interface BankAccount {
  readonly id: string;
  readonly name: string;
  readonly bank: string;
  readonly type: BankAccountType;
  readonly balance: string;
  readonly currency: string;
  readonly isSpendingAccount: boolean;
  readonly isSavingsAccount: boolean;
  readonly isProtectedSavings: boolean;
  readonly syncStatus: BankSyncStatus;
}

export interface RawBankTransaction {
  readonly accountId: string;
  readonly provider: BankProviderId;
  readonly providerTransactionId?: string;
  readonly occurredAt: string;
  readonly effectiveDate: string;
  readonly amount: string;
  readonly currency: "LKR";
  readonly merchant: string;
  readonly description: string;
  readonly metadata: SafeJsonObject;
}

export interface NormalizedBankTransaction extends RawBankTransaction {}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const EXACT_MONEY_PATTERN = /^-?(?:0|[1-9]\d*)\.\d{2}$/;
const CANONICAL_UTC_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const PROTOTYPE_POLLUTION_KEY_PATTERN = /^(?:__proto__|constructor|prototype)$/i;
const SECRET_METADATA_KEY_PATTERN = /^(?:access(?:[_-]?token)?|api[_-]?key|auth(?:orization|[_-]?token)?|bearer|card[_-]?pin|client[_-]?secret|credential(?:s)?|id[_-]?token|otp|pass(?:word|code)|pin|private[_-]?key|refresh[_-]?token|secret(?:[_-]?key)?|session[_-]?token|token)$/i;
const SECRET_VALUE_PATTERN = /(?:^bearer\s+\S|\b(?:access(?:[_-]?token)?|api[_-]?key|auth(?:orization|[_-]?token)?|bearer|card[_-]?pin|client[_-]?secret|credential(?:s)?|id[_-]?token|otp|pass(?:word|code)|pin|private[_-]?key|refresh[_-]?token|secret(?:[_-]?key)?|session[_-]?token|token)\s*[:=]\s*\S)/i;
const MAX_METADATA_DEPTH = 3;
const MAX_METADATA_BYTES = 4_096;

export function assertUuid(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new TypeError(`${label} must be a UUID`);
  }
}

export function assertCurrency(value: unknown, label: string, required?: string): asserts value is string {
  if (typeof value !== "string" || !CURRENCY_PATTERN.test(value) || (required !== undefined && value !== required)) {
    throw new TypeError(`${label} must be ${required ?? "a three-letter currency"}`);
  }
}

export function assertExactMoney(value: unknown, label: string, allowZero = true): asserts value is string {
  if (typeof value !== "string" || !EXACT_MONEY_PATTERN.test(value)) {
    throw new TypeError(`${label} must be exact two-decimal money`);
  }

  const money = MoneyValue.parse(value);
  if (!allowZero && money.raw === "0.00") {
    throw new RangeError(`${label} must not be zero`);
  }
}

export function assertInstant(value: unknown, label: string): asserts value is string {
  try {
    if (typeof value !== "string" || !CANONICAL_UTC_INSTANT_PATTERN.test(value) || Instant.parse(value).toString() !== value) {
      throw new TypeError();
    }
  } catch {
    throw new TypeError(`${label} must be a UTC timestamp`);
  }
}

export function assertLocalDate(value: unknown, label: string): asserts value is string {
  try {
    if (typeof value !== "string") throw new TypeError();
    LocalDate.parse(value);
  } catch {
    throw new TypeError(`${label} must be a valid local date`);
  }
}

export function assertNonEmptyText(value: unknown, label: string, maxLength = 240): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    throw new TypeError(`${label} must be bounded non-empty text`);
  }
}

export function sanitizeMetadata(value: unknown): SafeJsonObject {
  if (!isPlainJsonObject(value)) {
    throw new TypeError("metadata must be a plain JSON object");
  }

  const sanitized = sanitizeJsonObject(value, 0);
  if (Buffer.byteLength(JSON.stringify(sanitized), "utf8") > MAX_METADATA_BYTES) {
    throw new RangeError("metadata exceeds the safe size limit");
  }
  return sanitized;
}

function sanitizeJsonObject(value: Record<string, unknown>, depth: number): SafeJsonObject {
  if (depth > MAX_METADATA_DEPTH) {
    throw new RangeError("metadata exceeds the safe depth limit");
  }

  const output = Object.create(null) as Record<string, SafeJsonValue>;
  for (const [key, item] of Object.entries(value)) {
    if (
      key.length === 0 ||
      key.length > 100 ||
      PROTOTYPE_POLLUTION_KEY_PATTERN.test(key) ||
      SECRET_METADATA_KEY_PATTERN.test(key)
    ) {
      throw new TypeError("metadata contains a prohibited secret-like field");
    }
    output[key] = sanitizeJsonValue(item, depth + 1);
  }
  return Object.freeze(output);
}

function sanitizeJsonValue(value: unknown, depth: number): SafeJsonValue {
  if (typeof value === "string") {
    if (value.length > 1_000 || SECRET_VALUE_PATTERN.test(value)) {
      throw new TypeError("metadata contains a prohibited secret-like value");
    }
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("metadata must contain finite JSON values");
    return value;
  }
  if (typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) {
    if (depth > MAX_METADATA_DEPTH || value.length > 50) {
      throw new RangeError("metadata exceeds the safe depth or item limit");
    }
    return Object.freeze(value.map((item) => sanitizeJsonValue(item, depth + 1)));
  }
  if (isPlainJsonObject(value)) return sanitizeJsonObject(value, depth);
  throw new TypeError("metadata must contain JSON values only");
}

export function freezeTransaction(transaction: RawBankTransaction): NormalizedBankTransaction {
  return Object.freeze({ ...transaction, metadata: sanitizeMetadata(transaction.metadata) });
}

export function isBankProviderId(value: unknown): value is BankProviderId {
  return typeof value === "string" && BANK_PROVIDER_IDS.includes(value as BankProviderId);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
