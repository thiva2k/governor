import {
  createReversalPostings,
  postingSetAmount,
  validatePostingSet,
  type LedgerDirection,
  type LedgerPosting,
  type LedgerPostingStatus,
  type LedgerTransactionKind,
} from "../../domain/ledger";
import {
  createTransactionInputSchema,
  reversalInputSchema,
  transactionTransitionInputSchema,
  type ReversalInput,
} from "./transaction-schemas";
import { transitionTransactionState } from "./transaction-state";
import type { TransactionState } from "./transaction-state";

interface TransactionHeaderCreate {
  readonly operation: "CREATE";
  readonly id: string;
  readonly userId: string;
  readonly idempotencyKey: string;
  readonly kind: LedgerTransactionKind;
  readonly state: TransactionState;
  readonly amount: string;
  readonly currency: string;
  readonly effectiveDate: string;
  readonly replacesTransactionId?: string;
}

interface TransactionHeaderPatch {
  readonly operation: "PATCH";
  readonly id: string;
  readonly userId: string;
  readonly state: TransactionState;
  readonly expectedVersion: number;
  readonly nextVersion: number;
  readonly idempotencyKey?: never;
}

type TransactionHeader = TransactionHeaderCreate | TransactionHeaderPatch;

interface PostingWrite {
  readonly id: string;
  readonly accountId: string;
  readonly amount: string;
  readonly direction: LedgerDirection;
  readonly status: LedgerPostingStatus;
  readonly parentPostingId?: string;
  readonly merchant?: string;
  readonly notes?: string;
}

interface TransactionCompareAndSet {
  readonly aggregate: "transaction";
  readonly id: string;
  readonly userId: string;
  readonly expectedVersion: number;
  readonly nextState: TransactionState;
  readonly nextVersion: number;
}

interface PostingCompareAndSet {
  readonly aggregate: "posting";
  readonly id: string;
  readonly userId: string;
  readonly expectedVersion: number;
  readonly expectedReversed: false;
  readonly nextVersion: number;
  readonly reversed: true;
}

type CompareAndSet = TransactionCompareAndSet | PostingCompareAndSet;

interface ReversalSourceSnapshot {
  readonly id: string;
  readonly kind: LedgerTransactionKind;
  readonly state: TransactionState;
  readonly version: number;
  readonly amount: string;
  readonly currency: string;
  readonly effectiveDate: string;
  readonly postings: readonly {
    readonly id: string;
    readonly accountId: string;
    readonly amount: string;
    readonly direction: LedgerDirection;
    readonly status: LedgerPostingStatus;
    readonly expectedVersion: number;
    readonly reversed: boolean;
  }[];
}

export interface AtomicTransactionWriteCommand {
  readonly header: TransactionHeader;
  readonly postings: readonly PostingWrite[];
  readonly compareAndSet: readonly CompareAndSet[];
  readonly audit: {
    readonly action: "transaction.created" | "transaction.reversed" | "transaction.state_changed";
    readonly entityId: string;
    readonly payload:
      | { readonly transactionId: string; readonly kind: LedgerTransactionKind; readonly state: TransactionState; readonly amount: string }
      | { readonly transactionId: string; readonly previousState: TransactionState; readonly nextState: TransactionState; readonly expectedVersion: number; readonly nextVersion: number };
  };
  readonly outbox: {
    readonly type: "transaction.created" | "transaction.reversed" | "transaction.state_changed";
    readonly aggregateId: string;
    readonly idempotencyKey: string;
    readonly idempotency: {
      readonly uniqueConstraint: "OutboxEvent.idempotencyKey";
      readonly key: string;
    };
    readonly payload: { readonly transactionId: string; readonly state: TransactionState };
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

function writePostings(postings: readonly LedgerPosting[], metadata: readonly { readonly merchant?: string; readonly notes?: string }[] = []): readonly PostingWrite[] {
  return postings.map((posting, index) => ({
    id: posting.id,
    accountId: posting.accountId,
    amount: posting.amount.raw,
    direction: posting.direction,
    status: posting.status,
    ...(posting.parentPostingId === undefined ? {} : { parentPostingId: posting.parentPostingId }),
    ...(metadata[index]?.merchant === undefined ? {} : { merchant: metadata[index].merchant }),
    ...(metadata[index]?.notes === undefined ? {} : { notes: metadata[index].notes }),
  }));
}

function assertReversalEligible(source: ReversalInput["source"], postings: readonly LedgerPosting[]): void {
  if (source.state !== "POSTED" || postings.some((posting) => posting.status !== "CLEARED" || posting.reversed)) {
    throw new RangeError("Only eligible posted, non-reversed, cleared transactions can be reversed");
  }
}

function audit(
  action: AtomicTransactionWriteCommand["audit"]["action"],
  header: TransactionHeaderCreate,
): AtomicTransactionWriteCommand["audit"] {
  return {
    action,
    entityId: header.id,
    payload: { transactionId: header.id, kind: header.kind, state: header.state, amount: header.amount },
  };
}

function outbox(
  type: AtomicTransactionWriteCommand["outbox"]["type"],
  aggregateId: string,
  state: TransactionState,
  idempotencyKey: string,
): AtomicTransactionWriteCommand["outbox"] {
  return {
    type,
    aggregateId,
    idempotencyKey,
    idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: idempotencyKey },
    payload: { transactionId: aggregateId, state },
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
  const header: TransactionHeaderCreate = {
    operation: "CREATE",
    id: command.transaction.id,
    userId: command.userId,
    idempotencyKey: command.idempotencyKey,
    kind: command.transaction.kind,
    state: command.transaction.state,
    amount: command.transaction.amount.raw,
    currency: command.transaction.currency,
    effectiveDate: command.transaction.effectiveDate,
  };
  return Object.freeze({
    header,
    postings: writePostings(postings, command.postings),
    compareAndSet: [{
      aggregate: "transaction" as const,
      id: header.id,
      userId: command.userId,
      expectedVersion: command.transaction.expectedVersion,
      nextState: header.state,
      nextVersion: command.transaction.expectedVersion,
    }],
    audit: audit("transaction.created", header),
    outbox: outbox("transaction.created", header.id, header.state, command.idempotencyKey),
  });
}

export function createTransactionStateTransitionCommand(input: unknown): AtomicTransactionWriteCommand {
  const command = transactionTransitionInputSchema.parse(input);
  const transition = transitionTransactionState(command.transaction.state, command.nextState, command.transaction.expectedVersion);
  const header: TransactionHeaderPatch = {
    operation: "PATCH",
    id: command.transaction.id,
    userId: command.userId,
    state: transition.nextState,
    expectedVersion: command.transaction.expectedVersion,
    nextVersion: transition.nextVersion,
  };
  return Object.freeze({
    header,
    postings: [],
    compareAndSet: [{ aggregate: "transaction" as const, id: command.transaction.id, userId: command.userId, expectedVersion: command.transaction.expectedVersion, ...transition }],
    audit: {
      action: "transaction.state_changed" as const,
      entityId: header.id,
      payload: {
        transactionId: header.id,
        previousState: command.transaction.state,
        nextState: transition.nextState,
        expectedVersion: command.transaction.expectedVersion,
        nextVersion: transition.nextVersion,
      },
    },
    outbox: outbox("transaction.state_changed", header.id, header.state, command.idempotencyKey),
  });
}

export function createReversalWriteCommand(input: unknown): ReversalTransactionWriteCommand {
  const command = reversalInputSchema.parse(input);
  if (command.source.version !== command.source.expectedVersion || command.source.postings.some((posting) => posting.version !== posting.expectedVersion)) {
    throw new RangeError("A reversal cannot use stale expected versions");
  }
  const sourcePostings = toLedgerPostings(command.source.postings);
  validatePostingSet(sourcePostings);
  assertReversalEligible(command.source, sourcePostings);
  if (postingSetAmount(sourcePostings).raw !== command.source.amount.raw) {
    throw new RangeError("Transaction amount must equal the balanced posting amount");
  }
  const reversalId = `reversal:${command.source.id}`;
  const postings = createReversalPostings(reversalId, sourcePostings);
  const header: TransactionHeaderCreate = {
    operation: "CREATE",
    id: reversalId,
    userId: command.userId,
    idempotencyKey: command.idempotencyKey,
    kind: command.source.kind,
    state: "POSTED",
    amount: command.source.amount.raw,
    currency: command.source.currency,
    effectiveDate: command.source.effectiveDate,
    replacesTransactionId: command.source.id,
  };
  const sourceTransition = transitionTransactionState(command.source.state, "REVERSED", command.source.expectedVersion);
  return Object.freeze({
    header,
    postings: writePostings(postings),
    compareAndSet: [
      { aggregate: "transaction" as const, id: command.source.id, userId: command.userId, expectedVersion: command.source.expectedVersion, ...sourceTransition },
      ...command.source.postings.map((posting) => ({
        aggregate: "posting" as const,
        id: posting.id,
        userId: command.userId,
        expectedVersion: posting.expectedVersion,
        expectedReversed: false as const,
        nextVersion: posting.expectedVersion + 1,
        reversed: true as const,
      })),
    ],
    audit: audit("transaction.reversed", header),
    outbox: outbox("transaction.reversed", header.id, header.state, command.idempotencyKey),
    source: reversalSourceSnapshot(command.source),
  });
}
