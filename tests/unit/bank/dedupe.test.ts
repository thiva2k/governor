import { describe, expect, it } from "vitest";

import {
  dedupeTransactions,
  fingerprintFallbackTransaction,
  normalizeBankText,
  transactionDedupeKey,
} from "../../../src/lib/bank/dedupe";

const accountId = "11111111-1111-4111-8111-111111111111";

function row(overrides: Record<string, unknown> = {}) {
  return {
    accountId,
    provider: "MANUAL" as const,
    occurredAt: "2026-08-29T01:02:03.000Z",
    effectiveDate: "2026-08-29",
    amount: "-12.50",
    currency: "LKR" as const,
    merchant: "Café—Store",
    description: "Lunch, Colombo",
    metadata: {},
    ...overrides,
  };
}

describe("bank transaction dedupe", () => {
  it("normalizes unicode, punctuation, and whitespace deterministically", () => {
    expect(normalizeBankText("  Ca\u0301fe—STORE!  ")).toBe("cafe store");
    expect(normalizeBankText("Cafe store")).toBe("cafe store");
    expect(normalizeBankText(" . , ")).toBe("");
  });

  it("uses normalized provider/account/id as the primary key before fallback data", () => {
    const withPrimary = row({ providerTransactionId: " Ref- 123 " });
    const changed = row({ providerTransactionId: "ref 123", amount: "-99.00", merchant: "Other" });

    expect(transactionDedupeKey(withPrimary)).toBe("primary:MANUAL:11111111-1111-4111-8111-111111111111:ref 123");
    expect(transactionDedupeKey(changed)).toBe(transactionDedupeKey(withPrimary));
    expect(transactionDedupeKey(row())).toMatch(/^fallback:sha256:[a-f0-9]{64}$/);
  });

  it("uses unambiguous SHA-256 fallback fingerprints and rejects content-free fallback rows", () => {
    const separatorAttackA = row({ merchant: "alpha|beta", description: "gamma" });
    const separatorAttackB = row({ merchant: "alpha", description: "beta|gamma" });

    expect(fingerprintFallbackTransaction(separatorAttackA)).not.toBe(fingerprintFallbackTransaction(separatorAttackB));
    expect(fingerprintFallbackTransaction(row({ merchant: "Cafe Store", description: " lunch colombo " }))).toBe(
      fingerprintFallbackTransaction(row()),
    );
    expect(fingerprintFallbackTransaction(row({ provider: "HNB" }))).not.toBe(
      fingerprintFallbackTransaction(row({ provider: "MANUAL" })),
    );
    expect(() => fingerprintFallbackTransaction(row({ merchant: "", description: "" }))).toThrow("content");
  });

  it("returns stable order with duplicates and conflicts instead of silently dropping changed rows", () => {
    const earlier = row({ occurredAt: "2026-08-28T01:02:03.000Z", providerTransactionId: "same" });
    const duplicate = row({ providerTransactionId: "same" });
    const conflict = row({ providerTransactionId: "same", amount: "-13.50" });
    const otherAccount = row({ accountId: "22222222-2222-4222-8222-222222222222", providerTransactionId: "same" });

    expect(dedupeTransactions([duplicate, conflict, earlier, otherAccount]).map(({ key, status, transaction }) => ({ key, status, occurredAt: transaction.occurredAt }))).toEqual([
      { key: transactionDedupeKey(earlier), status: "NEW", occurredAt: earlier.occurredAt },
      { key: transactionDedupeKey(duplicate), status: "DUPLICATE", occurredAt: duplicate.occurredAt },
      { key: transactionDedupeKey(conflict), status: "CONFLICT", occurredAt: conflict.occurredAt },
      { key: transactionDedupeKey(otherAccount), status: "NEW", occurredAt: otherAccount.occurredAt },
    ]);
  });
});
