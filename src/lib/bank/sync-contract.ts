import { dedupeTransactions, normalizeBankText } from "./dedupe";
import {
  assertCurrency,
  assertExactMoney,
  assertInstant,
  assertLocalDate,
  assertUuid,
  freezeTransaction,
  isBankProviderId,
  isRecord,
  sanitizeMetadata,
  type NormalizedBankTransaction,
} from "./provider-types";

export interface SyncDiagnostic {
  readonly index: number;
  readonly status: "DUPLICATE" | "CONFLICT";
}

export interface ReadOnlySyncResult {
  readonly rows: readonly NormalizedBankTransaction[];
  readonly diagnostics: readonly SyncDiagnostic[];
}

/** Normalizes provider rows for preview/reconciliation only. It performs no financial writes. */
export function synchronizeReadOnlyTransactions(input: readonly unknown[]): ReadOnlySyncResult {
  const rows = input.map((item) => normalizeReadOnlyTransaction(item));
  const originalIndex = new Map<NormalizedBankTransaction, number>(rows.map((row, index) => [row, index]));
  const results = dedupeTransactions(rows);
  const diagnostics = results.flatMap(({ transaction, status }) =>
    status === "NEW" ? [] : [Object.freeze({ index: originalIndex.get(transaction) ?? -1, status })],
  );

  return Object.freeze({
    rows: Object.freeze(results.map(({ transaction }) => transaction)),
    diagnostics: Object.freeze(diagnostics),
  });
}

export function normalizeReadOnlyTransaction(input: unknown): NormalizedBankTransaction {
  if (!isRecord(input)) throw new TypeError("bank transaction must be an object");

  const { accountId, provider, providerTransactionId, occurredAt, effectiveDate, amount, currency, merchant, description, metadata } = input;
  assertUuid(accountId, "account");
  if (!isBankProviderId(provider)) throw new TypeError("provider is unsupported");
  assertInstant(occurredAt, "timestamp");
  assertLocalDate(effectiveDate, "date");
  assertExactMoney(amount, "money", false);
  assertCurrency(currency, "currency", "LKR");
  if (providerTransactionId !== undefined && (typeof providerTransactionId !== "string" || providerTransactionId.length > 240)) {
    throw new TypeError("provider transaction ID must be bounded text");
  }
  if (typeof merchant !== "string" || typeof description !== "string") {
    throw new TypeError("transaction text must be strings");
  }
  const normalizedMerchant = normalizeBankText(merchant);
  const normalizedDescription = normalizeBankText(description);
  if (!normalizedMerchant && !normalizedDescription) {
    throw new TypeError("transaction requires merchant or description content");
  }

  return freezeTransaction({
    accountId,
    provider,
    ...(providerTransactionId === undefined ? {} : { providerTransactionId }),
    occurredAt,
    effectiveDate,
    amount,
    currency: "LKR",
    merchant: normalizedMerchant,
    description: normalizedDescription,
    metadata: sanitizeMetadata(metadata),
  });
}
