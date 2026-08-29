import { describe, expect, it } from "vitest";

import { summarizeImpulseAnalytics } from "../../../../src/lib/app/impulse/impulse-analytics";

const owner = "11111111-1111-4111-8111-111111111111";

const base = [
  {
    id: "impulse-bought",
    userId: owner,
    state: "BOUGHT",
    amount: "10.00",
    createdAt: "2026-08-29T09:00:00.000Z",
    decidedAt: "2026-08-29T09:15:00.000Z",
  },
  {
    id: "impulse-skipped",
    userId: owner,
    state: "SKIPPED",
    amount: "20.00",
    createdAt: "2026-08-29T10:00:00.000Z",
    decidedAt: "2026-08-29T10:30:00.000Z",
  },
  {
    id: "impulse-expired",
    userId: owner,
    state: "EXPIRED",
    amount: "30.00",
    createdAt: "2026-08-29T11:00:00.000Z",
    decidedAt: "2026-08-29T11:20:00.000Z",
  },
  {
    id: "impulse-active",
    userId: owner,
    state: "PENDING",
    amount: "100.00",
    createdAt: "2026-08-29T12:00:00.000Z",
  },
] as const;

describe("impulse analytics", () => {
  it("counts terminal outcomes, computes avoided value, elapsed time, and avoided-max deterministically", () => {
    const summary = summarizeImpulseAnalytics({ owner, impulses: base });
    expect(summary).toEqual({
      owner,
      totalEntries: 4,
      boughtCount: 1,
      skippedCount: 1,
      expiredCount: 1,
      avoidedCount: 2,
      totalMoneyAvoided: "50.00",
      averageCoolingOffMinutes: "21.67",
      largestAvoidedPurchase: "30.00",
    });
  });

  it("includes bought decisions and returns a decimal-string average in minutes", () => {
    const summary = summarizeImpulseAnalytics({ owner, impulses: [
      { ...base[0], decidedAt: "2026-08-29T09:00:01.000Z" },
      { ...base[1], createdAt: "2026-08-29T10:00:00.000Z", decidedAt: "2026-08-29T10:00:02.000Z" },
    ] });

    expect(summary.averageCoolingOffMinutes).toBe("0.03");
  });

  it("deduplicates identical snapshots and fails closed on conflicting duplicate rows", () => {
    const duplicates = [...base, { ...base[0] }];
    expect(summarizeImpulseAnalytics({ owner, impulses: duplicates })).toEqual({
      owner,
      totalEntries: 4,
      boughtCount: 1,
      skippedCount: 1,
      expiredCount: 1,
      avoidedCount: 2,
      totalMoneyAvoided: "50.00",
      averageCoolingOffMinutes: "21.67",
      largestAvoidedPurchase: "30.00",
    });

    const conflicting = [...base, { ...base[1], state: "SKIPPED", amount: "21.00", id: "impulse-skipped", createdAt: "2026-08-29T10:00:00.000Z", decidedAt: "2026-08-29T10:30:00.000Z" }];
    expect(() => summarizeImpulseAnalytics({ owner, impulses: conflicting })).toThrow("conflicting");
  });

  it("ignores malformed or cross-owner records before aggregation", () => {
    expect(() => summarizeImpulseAnalytics({ owner, impulses: [{ ...base[0], owner: "bad-owner" as string, userId: "99999999-9999-4999-8999-999999999999", amount: "10.00" }] as never })).toThrow("owner");
    expect(() => summarizeImpulseAnalytics({ owner, impulses: [{ ...base[0], userId: owner, state: "EXPIRED", decidedAt: undefined }] as never })).toThrow("decided");
    expect(() => summarizeImpulseAnalytics({ owner, impulses: [{ ...base[0], userId: owner, amount: "bad" }] as never })).toThrow("amount");
  });

  it("returns explicit zero-data values when no terminal states exist", () => {
    const summary = summarizeImpulseAnalytics({ owner, impulses: [base[3]] });
    expect(summary).toEqual({
      owner,
      totalEntries: 1,
      boughtCount: 0,
      skippedCount: 0,
      expiredCount: 0,
      avoidedCount: 0,
      totalMoneyAvoided: "0.00",
      averageCoolingOffMinutes: "0.00",
      largestAvoidedPurchase: "0.00",
    });
  });
});
