import { describe, expect, it } from "vitest";

import {
  calculateTransactionKpiDeltas,
  createReversalPostings,
  ledgerNet,
  settlePostingSet,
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
    const result = settlePostingSet(
      [posting("debit", "DEBIT", "120.00", "PENDING"), posting("credit", "CREDIT", "120.00", "PENDING")],
      MoneyValue.parse("40.00"),
    );

    expect(result.cleared.map((item) => [item.id, item.amount.raw, item.status])).toEqual([
      ["debit", "40.00", "CLEARED"],
      ["credit", "40.00", "CLEARED"],
    ]);
    expect(result.pending.map((item) => [item.id, item.amount.raw, item.status])).toEqual([
      ["debit", "80.00", "PENDING"],
      ["credit", "80.00", "PENDING"],
    ]);
    expect(() => settlePostingSet(result.pending, MoneyValue.parse("0.00"))).toThrow("positive");
    expect(() => settlePostingSet(result.pending, MoneyValue.parse("80.01"))).toThrow("greater");
    expect(settlePostingSet(result.pending, MoneyValue.parse("80.00")).pending).toEqual([]);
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
});
