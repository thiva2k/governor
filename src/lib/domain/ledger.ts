import { MoneyValue } from "./money";

export type LedgerDirection = "DEBIT" | "CREDIT";
export type LedgerPostingStatus = "PENDING" | "CLEARED" | "FAILED" | "CANCELLED";
export type LedgerTransactionKind = "EXPENSE" | "INCOME" | "TRANSFER" | "SAVINGS" | "ADJUSTMENT";

export interface LedgerPosting {
  readonly id: string;
  readonly accountId: string;
  readonly amount: MoneyValue;
  readonly direction: LedgerDirection;
  readonly status: LedgerPostingStatus;
  readonly version: number;
  readonly reversed: boolean;
  readonly parentPostingId?: string;
}

export interface TransactionKpiDeltas {
  readonly income: MoneyValue;
  readonly expense: MoneyValue;
  readonly savings: MoneyValue;
  readonly budgetUsage: MoneyValue;
  readonly safeToSpend: MoneyValue;
}

export interface PostingSettlement {
  readonly cleared: readonly LedgerPosting[];
  readonly pending: readonly LedgerPosting[];
}

const zero = (): MoneyValue => MoneyValue.parse("0.00");

function isPositive(amount: MoneyValue): boolean {
  return amount.raw !== "0.00" && amount.raw !== "-0.00" && !amount.raw.startsWith("-");
}

function isNegative(amount: MoneyValue): boolean {
  return amount.raw.startsWith("-") && amount.raw !== "-0.00";
}

function sum(postings: readonly LedgerPosting[], direction: LedgerDirection): MoneyValue {
  return postings
    .filter((posting) => posting.direction === direction)
    .reduce((total, posting) => total.add(posting.amount), zero());
}

export function validatePostingSet(postings: readonly LedgerPosting[]): readonly LedgerPosting[] {
  if (postings.length < 2) {
    throw new RangeError("A posting set requires at least one debit and one credit");
  }

  const ids = new Set<string>();
  for (const posting of postings) {
    if (ids.has(posting.id)) {
      throw new RangeError("A posting set cannot contain a duplicate posting id");
    }
    ids.add(posting.id);
    if (!isPositive(posting.amount)) {
      throw new RangeError("Posting amounts must be positive");
    }
  }

  const debits = sum(postings, "DEBIT");
  const credits = sum(postings, "CREDIT");
  if (debits.raw !== credits.raw) {
    throw new RangeError("A posting set must be balanced");
  }
  return postings;
}

export function postingSetAmount(postings: readonly LedgerPosting[]): MoneyValue {
  validatePostingSet(postings);
  return sum(postings, "DEBIT");
}

export function ledgerNet(postings: readonly LedgerPosting[]): MoneyValue {
  return postings.reduce(
    (net, posting) => (posting.direction === "DEBIT" ? net.add(posting.amount) : net.subtract(posting.amount)),
    zero(),
  );
}

export function calculateTransactionKpiDeltas(
  kind: LedgerTransactionKind,
  amount: MoneyValue,
  status: LedgerPostingStatus,
): TransactionKpiDeltas {
  const empty = { income: zero(), expense: zero(), savings: zero(), budgetUsage: zero(), safeToSpend: zero() };
  if (kind === "TRANSFER" || status !== "CLEARED") {
    return empty;
  }

  if (kind === "INCOME") {
    return { ...empty, income: amount, safeToSpend: amount };
  }
  if (kind === "EXPENSE") {
    return { ...empty, expense: amount, budgetUsage: amount, safeToSpend: zero().subtract(amount) };
  }
  if (kind === "SAVINGS") {
    return { ...empty, savings: amount, safeToSpend: zero().subtract(amount) };
  }
  return empty;
}

function smaller(left: MoneyValue, right: MoneyValue): MoneyValue {
  return isNegative(left.subtract(right)) ? left : right;
}

function settleDirection(postings: readonly LedgerPosting[], amount: MoneyValue): PostingSettlement {
  let remaining = amount;
  const cleared: LedgerPosting[] = [];
  const pending: LedgerPosting[] = [];

  for (const posting of postings) {
    const clearedAmount = smaller(posting.amount, remaining);
    const residualAmount = posting.amount.subtract(clearedAmount);
    if (isPositive(clearedAmount)) {
      cleared.push({ ...posting, amount: clearedAmount, status: "CLEARED" });
    }
    if (isPositive(residualAmount)) {
      pending.push({ ...posting, amount: residualAmount, status: "PENDING" });
    }
    remaining = remaining.subtract(clearedAmount);
  }

  return { cleared, pending };
}

export function settlePostingSet(postings: readonly LedgerPosting[], amount: MoneyValue): PostingSettlement {
  const total = postingSetAmount(postings);
  if (!isPositive(amount)) {
    throw new RangeError("Settlement amount must be positive");
  }
  if (isNegative(total.subtract(amount))) {
    throw new RangeError("Settlement amount cannot be greater than the unsettled total");
  }
  if (postings.some((posting) => posting.status !== "PENDING")) {
    throw new RangeError("Only pending postings can be settled");
  }

  const debitSettlement = settleDirection(postings.filter((posting) => posting.direction === "DEBIT"), amount);
  const creditSettlement = settleDirection(postings.filter((posting) => posting.direction === "CREDIT"), amount);
  const cleared = [...debitSettlement.cleared, ...creditSettlement.cleared];
  const pending = [...debitSettlement.pending, ...creditSettlement.pending];
  if (cleared.length > 0) {
    validatePostingSet(cleared);
  }
  if (pending.length > 0) {
    validatePostingSet(pending);
  }
  return { cleared, pending };
}

export function createReversalPostings(
  reversalTransactionId: string,
  sourcePostings: readonly LedgerPosting[],
): readonly LedgerPosting[] {
  validatePostingSet(sourcePostings);
  const inverse: LedgerPosting[] = sourcePostings.map((posting) => ({
    ...posting,
    id: `${reversalTransactionId}:${posting.id}`,
    direction: posting.direction === "DEBIT" ? "CREDIT" as const : "DEBIT" as const,
    version: 0,
    reversed: false,
    parentPostingId: posting.id,
  }));
  validatePostingSet(inverse);
  return inverse;
}
