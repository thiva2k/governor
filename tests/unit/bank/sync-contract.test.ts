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
    expect(Object.getPrototypeOf(result.rows[0]?.metadata)).toBeNull();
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

  it("requires canonical UTC timestamps and accepts no offset variants", () => {
    expect(() => synchronizeReadOnlyTransactions([{
      accountId,
      provider: "MANUAL",
      occurredAt: "2026-08-29T06:32:03.000+05:30",
      effectiveDate: "2026-08-29",
      amount: "-12.50",
      currency: "LKR",
      merchant: "Store",
      description: "Lunch",
      metadata: {},
    }])).toThrow("timestamp");
  });

  it("accepts only plain JSON metadata and blocks pollution and broader secret fields", () => {
    class MetadataRecord {
      readonly source = "manual";
    }
    const base = {
      accountId,
      provider: "MANUAL",
      occurredAt: "2026-08-29T01:02:03.000Z",
      effectiveDate: "2026-08-29",
      amount: "-12.50",
      currency: "LKR",
      merchant: "Store",
      description: "Lunch",
    };
    const nullPrototypeMetadata = Object.assign(Object.create(null), { source: "manual" });

    expect(synchronizeReadOnlyTransactions([{ ...base, metadata: nullPrototypeMetadata }]).rows[0]?.metadata).toEqual({ source: "manual" });
    expect(synchronizeReadOnlyTransactions([{
      ...base,
      metadata: { valid: true, paid: "yes", sourceId: "manual-import" },
    }]).rows[0]?.metadata).toEqual({ valid: true, paid: "yes", sourceId: "manual-import" });
    expect(synchronizeReadOnlyTransactions([{
      ...base,
      metadata: { note: "paid for a valid sourceId", merchantText: "tokenized rewards" },
    }]).rows[0]?.metadata).toEqual({ note: "paid for a valid sourceId", merchantText: "tokenized rewards" });
    for (const metadata of [
      new Date(),
      new MetadataRecord(),
      JSON.parse('{"__proto__":"pollute"}'),
      { constructor: "pollute" },
      { prototype: "pollute" },
      { apiKey: "do-not-echo" },
      { privateKey: "do-not-echo" },
      { accessToken: "do-not-echo" },
      { authToken: "do-not-echo" },
      { password: "do-not-echo" },
      { pin: "do-not-echo" },
      { otp: "do-not-echo" },
      { cardPin: "do-not-echo" },
    ]) {
      expect(() => synchronizeReadOnlyTransactions([{ ...base, metadata }])).toThrow("metadata");
    }
    for (const metadata of [
      { note: "token: abc" },
      { note: "secret=abc" },
      { note: "passcode: abc" },
      { note: "authorization: Bearer abc" },
      { note: "Bearer abc" },
    ]) {
      expect(() => synchronizeReadOnlyTransactions([{ ...base, metadata }])).toThrow("metadata");
    }
  });
});
