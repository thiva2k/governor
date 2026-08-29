import { createHash } from "node:crypto";

import type { NormalizedBankTransaction } from "./provider-types";

export type DedupeStatus = "NEW" | "DUPLICATE" | "CONFLICT";
export interface DedupeResult {
  readonly transaction: NormalizedBankTransaction;
  readonly key: string;
  readonly status: DedupeStatus;
}

export function normalizeBankText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("en-LK")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

export function transactionDedupeKey(transaction: NormalizedBankTransaction): string {
  const providerId = transaction.providerTransactionId ? normalizeBankText(transaction.providerTransactionId) : "";
  if (providerId) {
    return `primary:${transaction.provider}:${transaction.accountId}:${providerId}`;
  }
  return `fallback:sha256:${fingerprintFallbackTransaction(transaction)}`;
}

export function fingerprintFallbackTransaction(transaction: NormalizedBankTransaction): string {
  const merchant = normalizeBankText(transaction.merchant);
  const description = normalizeBankText(transaction.description);
  if (!merchant && !description) {
    throw new TypeError("fallback transaction requires merchant or description content");
  }
  return sha256(canonicalEncode([
    transaction.provider,
    transaction.accountId,
    transaction.effectiveDate,
    transaction.amount,
    merchant,
    description,
  ]));
}

export function dedupeTransactions(
  transactions: readonly NormalizedBankTransaction[],
): readonly DedupeResult[] {
  const ordered = transactions
    .map((transaction, index) => ({ transaction, index, key: transactionDedupeKey(transaction) }))
    .sort((left, right) =>
      left.transaction.occurredAt.localeCompare(right.transaction.occurredAt) ||
      left.key.localeCompare(right.key) ||
      left.index - right.index,
    );
  const canonicalByKey = new Map<string, string>();

  return Object.freeze(ordered.map(({ transaction, key }) => {
    const canonical = canonicalTransaction(transaction);
    const previous = canonicalByKey.get(key);
    const status: DedupeStatus = previous === undefined ? "NEW" : previous === canonical ? "DUPLICATE" : "CONFLICT";
    if (previous === undefined) canonicalByKey.set(key, canonical);
    return Object.freeze({ transaction, key, status });
  }));
}

function canonicalTransaction(transaction: NormalizedBankTransaction): string {
  return canonicalEncode([
    transaction.accountId,
    transaction.effectiveDate,
    transaction.amount,
    transaction.currency,
    normalizeBankText(transaction.merchant),
    normalizeBankText(transaction.description),
  ]);
}

function canonicalEncode(fields: readonly string[]): string {
  return fields.map((field) => `${Buffer.byteLength(field, "utf8")}:${field}`).join("");
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
