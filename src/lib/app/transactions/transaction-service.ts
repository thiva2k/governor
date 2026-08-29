import {
  createReversalPostings,
  postingSetAmount,
  validatePostingSet,
  type LedgerPosting,
} from "../../domain/ledger";
import {
  createTransactionInputSchema,
  reversalInputSchema,
  transactionTransitionInputSchema,
  type ReversalInput,
} from "./transaction-schemas";
import { transitionTransactionState } from "./transaction-state";

interface TransactionHeader {
  readonly id: string;
  readonly userId: string;
  readonly kind: string;
  readonly state: string;
  readonly amount: string;
  readonly currency: string;
  readonly effectiveDate: string;
  readonly replacesTransactionId?: string;
}

interface PostingWrite {
  readonly id: string;
  readonly accountId: string;
  readonly amount: string;
  readonly direction: string;
  readonly status: string;
  readonly parentPostingId?: string;
}

interface CompareAndSet {
  readonly aggregate: "transaction" | "posting";
  readonly id: string;
  readonly expectedVersion: number;
  readonly nextState?: string;
  readonly nextVersion?: number;
  readonly reversed?: boolean;
}

interface ReversalSourceSnapshot {
  readonly id: string;
  readonly kind: string;
  readonly state: string;
  readonly version: number;
  readonly amount: string;
  readonly currency: string;
  readonly effectiveDate: string;
  readonly postings: readonly {
    readonly id: string;
    readonly accountId: string;
    readonly amount: string;
    readonly direction: string;
    readonly status: string;
    readonly expectedVersion: number;
    readonly reversed: boolean;
  }[];
}

export interface AtomicTransactionWriteCommand {
  readonly header: TransactionHeader;
  readonly postings: readonly PostingWrite[];
  readonly compareAndSet: readonly CompareAndSet[];
  readonly audit: {
    readonly action: string;
    readonly entityId: string;
    readonly payload: { readonly transactionId: string; readonly kind: string; readonly state: string; readonly amount: string };
  };
  readonly outbox: {
    readonly type: string;
    readonly aggregateId: string;
    readonly idempotencyKey: string;
    readonly payload: { readonly transactionId: string; readonly state: string };
  };
  readonly source?: ReversalSourceSnapshot;
}

export interface ReversalTransactionWriteCommand extends AtomicTransactionWriteCommand {
  readonly source: ReversalSourceSnapshot;
}

function toLedgerPostings(postings: readonly {
  readonly id: string;
  readonly accountId: string;
  readonly amount: LedgerPosting["amount"];
  readonly direction: LedgerPosting["direction"];
  readonly status: LedgerPosting["status"];
  readonly expectedVersion: number;
  readonly reversed?: boolean;
}[]): readonly LedgerPosting[] {
  return postings.map((posting) => ({
    id: posting.id,
    accountId: posting.accountId,
    amount: posting.amount,
    direction: posting.direction,
    status: posting.status,
    version: posting.expectedVersion,
    reversed: posting.reversed ?? false,
  }));
}

function writePostings(postings: readonly LedgerPosting[]): readonly PostingWrite[] {
  return postings.map((posting) => ({
    id: posting.id,
    accountId: posting.accountId,
    amount: posting.amount.raw,
    direction: posting.direction,
    status: posting.status,
    ...(posting.parentPostingId === undefined ? {} : { parentPostingId: posting.parentPostingId }),
  }));
}

function assertReversalEligible(source: ReversalInput["source"], postings: readonly LedgerPosting[]): void {
  if (source.state !== "POSTED" || postings.some((posting) => posting.status !== "CLEARED" || posting.reversed)) {
    throw new RangeError("Only eligible posted, non-reversed, cleared transactions can be reversed");
  }
}

function audit(action: string, header: TransactionHeader): AtomicTransactionWriteCommand["audit"] {
  return {
    action,
    entityId: header.id,
    payload: { transactionId: header.id, kind: header.kind, state: header.state, amount: header.amount },
  };
}

function outbox(type: string, header: TransactionHeader, idempotencyKey: string): AtomicTransactionWriteCommand["outbox"] {
  return {
    type,
    aggregateId: header.id,
    idempotencyKey,
    payload: { transactionId: header.id, state: header.state },
  };
}

function reversalSourceSnapshot(source: ReversalInput["source"]): ReversalSourceSnapshot {
  return {
    ...source,
    amount: source.amount.raw,
    postings: source.postings.map((posting) => ({ ...posting, amount: posting.amount.raw })),
  };
}

export function createTransactionWriteCommand(input: unknown): AtomicTransactionWriteCommand {
  const command = createTransactionInputSchema.parse(input);
  const postings = toLedgerPostings(command.postings);
  validatePostingSet(postings);
  if (postingSetAmount(postings).raw !== command.transaction.amount.raw) {
    throw new RangeError("Transaction amount must equal the balanced posting amount");
  }
  const header: TransactionHeader = {
    id: command.transaction.id,
    userId: command.userId,
    kind: command.transaction.kind,
    state: command.transaction.state,
    amount: command.transaction.amount.raw,
    currency: command.transaction.currency,
    effectiveDate: command.transaction.effectiveDate,
  };
  return Object.freeze({
    header,
    postings: writePostings(postings),
    compareAndSet: [{ aggregate: "transaction" as const, id: header.id, expectedVersion: command.transaction.expectedVersion }],
    audit: audit("transaction.created", header),
    outbox: outbox("transaction.created", header, command.idempotencyKey),
  });
}

export function createTransactionStateTransitionCommand(input: unknown): AtomicTransactionWriteCommand {
  const command = transactionTransitionInputSchema.parse(input);
  const transition = transitionTransactionState(command.currentState, command.nextState, command.expectedVersion);
  const header: TransactionHeader = {
    id: command.transactionId,
    userId: command.userId,
    kind: "ADJUSTMENT",
    state: transition.nextState,
    amount: "0.00",
    currency: "LKR",
    effectiveDate: "1970-01-01",
  };
  return Object.freeze({
    header,
    postings: [],
    compareAndSet: [{ aggregate: "transaction" as const, id: command.transactionId, expectedVersion: command.expectedVersion, ...transition }],
    audit: audit("transaction.state_changed", header),
    outbox: outbox("transaction.state_changed", header, command.idempotencyKey),
  });
}

export function createReversalWriteCommand(input: unknown): ReversalTransactionWriteCommand {
  const command = reversalInputSchema.parse(input);
  const sourcePostings = toLedgerPostings(command.source.postings);
  validatePostingSet(sourcePostings);
  assertReversalEligible(command.source, sourcePostings);
  if (postingSetAmount(sourcePostings).raw !== command.source.amount.raw) {
    throw new RangeError("Transaction amount must equal the balanced posting amount");
  }
  const reversalId = `reversal:${command.source.id}`;
  const postings = createReversalPostings(reversalId, sourcePostings);
  const header: TransactionHeader = {
    id: reversalId,
    userId: command.userId,
    kind: command.source.kind,
    state: "POSTED",
    amount: command.source.amount.raw,
    currency: command.source.currency,
    effectiveDate: command.source.effectiveDate,
    replacesTransactionId: command.source.id,
  };
  const sourceTransition = transitionTransactionState(command.source.state, "REVERSED", command.source.version);
  return Object.freeze({
    header,
    postings: writePostings(postings),
    compareAndSet: [
      { aggregate: "transaction" as const, id: command.source.id, expectedVersion: command.source.version, ...sourceTransition },
      ...command.source.postings.map((posting) => ({ aggregate: "posting" as const, id: posting.id, expectedVersion: posting.expectedVersion, reversed: true })),
    ],
    audit: audit("transaction.reversed", header),
    outbox: outbox("transaction.reversed", header, command.idempotencyKey),
    source: reversalSourceSnapshot(command.source),
  });
}
