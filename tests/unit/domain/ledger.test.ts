import { describe, expect, it } from "vitest";

import {
  calculateTransactionKpiDeltas,
  createReversalPostings,
  ledgerNet,
  settlePostingSet,
  type SettlementIdFactory,
  validatePostingSet,
  type LedgerPosting,
} from "../../../src/lib/domain/ledger";
import { MoneyValue } from "../../../src/lib/domain/money";

function posting(
  id: string,
  direction: LedgerPosting["direction"],
  amount = "100.00",
  status: LedgerPosting["status"] = "CLEARED",
): LedgerPosting {
  return {
    id,
    accountId: `${id}-account`,
    amount: MoneyValue.parse(amount),
    direction,
    status,
    version: 0,
    reversed: false,
  };
}

describe("ledger posting sets", () => {
  it("accepts only non-empty, positive, unique, exactly balanced postings", () => {
    const postings = [posting("debit", "DEBIT"), posting("credit", "CREDIT")];

    expect(validatePostingSet(postings)).toEqual(postings);
    expect(() => validatePostingSet([])).toThrow("at least one debit and one credit");
    expect(() => validatePostingSet([posting("same", "DEBIT"), posting("same", "CREDIT")])).toThrow(
      "duplicate posting id",
    );
    expect(() => validatePostingSet([posting("zero", "DEBIT", "0.00"), posting("credit", "CREDIT")])).toThrow(
      "positive",
    );
    expect(() => validatePostingSet([posting("debit", "DEBIT", "99.99"), posting("credit", "CREDIT")])).toThrow(
      "balanced",
    );
  });

  it("makes transfers deterministically neutral and excludes pending posting values from KPIs", () => {
    expect(calculateTransactionKpiDeltas("TRANSFER", MoneyValue.parse("75.00"), "CLEARED")).toEqual({
      income: MoneyValue.parse("0.00"),
      expense: MoneyValue.parse("0.00"),
      savings: MoneyValue.parse("0.00"),
      budgetUsage: MoneyValue.parse("0.00"),
      safeToSpend: MoneyValue.parse("0.00"),
    });
    expect(calculateTransactionKpiDeltas("EXPENSE", MoneyValue.parse("75.00"), "PENDING")).toEqual({
      income: MoneyValue.parse("0.00"),
      expense: MoneyValue.parse("0.00"),
      savings: MoneyValue.parse("0.00"),
      budgetUsage: MoneyValue.parse("0.00"),
      safeToSpend: MoneyValue.parse("0.00"),
    });
  });

  it("settles a balanced portion exactly and leaves the only remaining amount pending", () => {
    const ids: SettlementIdFactory = {
      residualPostingId: (sourcePostingId) => sourcePostingId === "debit"
        ? "11111111-1111-4111-8111-111111111111"
        : "22222222-2222-4222-8222-222222222222",
    };
    const result = settlePostingSet(
      [posting("debit", "DEBIT", "120.00", "PENDING"), posting("credit", "CREDIT", "120.00", "PENDING")],
      MoneyValue.parse("40.00"),
      ids,
    );

    expect(result.cleared.map((item) => [item.id, item.amount.raw, item.status])).toEqual([
      ["debit", "40.00", "CLEARED"],
      ["credit", "40.00", "CLEARED"],
    ]);
    expect(result.pending.map((item) => [item.id, item.amount.raw, item.status])).toEqual([
      ["11111111-1111-4111-8111-111111111111", "80.00", "PENDING"],
      ["22222222-2222-4222-8222-222222222222", "80.00", "PENDING"],
    ]);
    expect(() => settlePostingSet(result.pending, MoneyValue.parse("0.00"), ids)).toThrow("positive");
    expect(() => settlePostingSet(result.pending, MoneyValue.parse("80.01"), ids)).toThrow("greater");
    expect(settlePostingSet(result.pending, MoneyValue.parse("80.00"), ids).pending).toEqual([]);
  });

  it("creates deterministic inverse append-only postings that restore the net ledger effect", () => {
    const source = [posting("debit", "DEBIT", "30.00"), posting("credit", "CREDIT", "30.00")];
    const inverse = createReversalPostings("reversal:transaction-1", source);

    expect(inverse).toEqual([
      expect.objectContaining({ id: "reversal:transaction-1:debit", direction: "CREDIT", parentPostingId: "debit" }),
      expect.objectContaining({ id: "reversal:transaction-1:credit", direction: "DEBIT", parentPostingId: "credit" }),
    ]);
    expect(ledgerNet([...source, ...inverse]).raw).toBe("0.00");
  });

  it("keeps every transfer KPI neutral for every posting status", () => {
    for (const status of ["PENDING", "CLEARED", "FAILED", "CANCELLED"] as const) {
      const deltas = calculateTransactionKpiDeltas("TRANSFER", MoneyValue.parse("75.00"), status);

      for (const value of Object.values(deltas)) {
        expect(value.raw).toBe("0.00");
      }
    }
  });

  it("settles multi-leg postings with versioned CAS updates and UUID residual creates", () => {
    const source = [
      posting("11111111-1111-4111-8111-111111111111", "DEBIT", "25.00", "PENDING"),
      posting("22222222-2222-4222-8222-222222222222", "DEBIT", "75.00", "PENDING"),
      posting("33333333-3333-4333-8333-333333333333", "CREDIT", "100.00", "PENDING"),
    ].map((item, index) => ({ ...item, version: index + 3 }));
    const residualIds: SettlementIdFactory = {
      residualPostingId: (sourcePostingId) => ({
        "22222222-2222-4222-8222-222222222222": "44444444-4444-4444-8444-444444444444",
        "33333333-3333-4333-8333-333333333333": "55555555-5555-4555-8555-555555555555",
      })[sourcePostingId] ?? "66666666-6666-4666-8666-666666666666",
    };

    const settlement = settlePostingSet(source, MoneyValue.parse("40.00"), residualIds);
    const allIds = [...settlement.cleared, ...settlement.pending].map((item) => item.id);

    expect(new Set(allIds).size).toBe(allIds.length);
    expect(settlement.compareAndSet).toEqual([
      expect.objectContaining({ id: source[0].id, expectedVersion: 3, nextVersion: 4, nextAmount: "25.00", nextStatus: "CLEARED" }),
      expect.objectContaining({ id: source[1].id, expectedVersion: 4, nextVersion: 5, nextAmount: "15.00", nextStatus: "CLEARED" }),
      expect.objectContaining({ id: source[2].id, expectedVersion: 5, nextVersion: 6, nextAmount: "40.00", nextStatus: "CLEARED" }),
    ]);
    expect(settlement.residualCreates).toEqual([
      expect.objectContaining({ sourcePostingId: source[1].id, posting: expect.objectContaining({ id: "44444444-4444-4444-8444-444444444444", amount: expect.objectContaining({ raw: "60.00" }) }) }),
      expect.objectContaining({ sourcePostingId: source[2].id, posting: expect.objectContaining({ id: "55555555-5555-4555-8555-555555555555", amount: expect.objectContaining({ raw: "60.00" }) }) }),
    ]);
    expect(settlement.cleared.filter((item) => item.direction === "DEBIT").reduce((total, item) => total.add(item.amount), MoneyValue.parse("0.00")).raw).toBe("40.00");
    expect(settlement.pending.filter((item) => item.direction === "CREDIT").reduce((total, item) => total.add(item.amount), MoneyValue.parse("0.00")).raw).toBe("60.00");
  });

  it("preserves exact pennies and original totals under arbitrary posting order, with no residual on full settlement", () => {
    const source = [
      posting("11111111-1111-4111-8111-111111111111", "DEBIT", "0.01", "PENDING"),
      posting("22222222-2222-4222-8222-222222222222", "DEBIT", "0.02", "PENDING"),
      posting("33333333-3333-4333-8333-333333333333", "CREDIT", "0.03", "PENDING"),
    ];
    const ids: SettlementIdFactory = {
      residualPostingId: (sourcePostingId) => ({
        "11111111-1111-4111-8111-111111111111": "44444444-4444-4444-8444-444444444444",
        "22222222-2222-4222-8222-222222222222": "55555555-5555-4555-8555-555555555555",
        "33333333-3333-4333-8333-333333333333": "66666666-6666-4666-8666-666666666666",
      })[sourcePostingId]!,
    };

    for (const ordered of [source, [...source].reverse()]) {
      const partial = settlePostingSet(ordered, MoneyValue.parse("0.02"), ids);
      const total = [...partial.cleared, ...partial.pending]
        .filter((item) => item.direction === "DEBIT")
        .reduce((sum, item) => sum.add(item.amount), MoneyValue.parse("0.00"));

      expect(total.raw).toBe("0.03");
      expect(ledgerNet(partial.cleared).raw).toBe("0.00");
      expect(ledgerNet(partial.pending).raw).toBe("0.00");
    }

    const full = settlePostingSet(source, MoneyValue.parse("0.03"), ids);
    expect(full.pending).toEqual([]);
    expect(full.residualCreates).toEqual([]);
  });
});
