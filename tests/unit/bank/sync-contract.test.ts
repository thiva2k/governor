import { describe, expect, it } from "vitest";

import { synchronizeReadOnlyTransactions } from "../../../src/lib/bank/sync-contract";

const accountId = "11111111-1111-4111-8111-111111111111";

describe("read-only bank synchronization contract", () => {
  it("normalizes safe rows and returns duplicate/conflict diagnostics without persistence commands", () => {
    const result = synchronizeReadOnlyTransactions([
      {
        accountId,
        provider: "MANUAL",
        occurredAt: "2026-08-29T01:02:03.000Z",
        effectiveDate: "2026-08-29",
        amount: "-12.50",
        currency: "LKR",
        merchant: "Café—Store",
        description: " Lunch ",
        metadata: { importSource: "manual" },
      },
      {
        accountId,
        provider: "MANUAL",
        occurredAt: "2026-08-29T01:02:03.000Z",
        effectiveDate: "2026-08-29",
        amount: "-12.50",
        currency: "LKR",
        merchant: "Cafe Store",
        description: "Lunch",
        metadata: { importSource: "manual" },
      },
    ]);

    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ merchant: "cafe store", description: "lunch", amount: "-12.50" });
    expect(result.diagnostics).toEqual([{ index: 1, status: "DUPLICATE" }]);
    expect(result).not.toHaveProperty("writes");
    expect(result).not.toHaveProperty("createTransaction");
    expect(Object.isFrozen(result.rows[0])).toBe(true);
  });

  it("fails closed without exposing raw unsafe metadata", () => {
    expect(() => synchronizeReadOnlyTransactions([{
      accountId,
      provider: "MANUAL",
      occurredAt: "2026-08-29T01:02:03.000Z",
      effectiveDate: "2026-08-29",
      amount: "-12.50",
      currency: "LKR",
      merchant: "Store",
      description: "Lunch",
      metadata: { password: "do-not-echo" },
    }])).toThrow("metadata");
  });
});
