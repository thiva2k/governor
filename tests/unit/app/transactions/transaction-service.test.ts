import { describe, expect, it } from "vitest";

import {
  createReversalWriteCommand,
  createTransactionStateTransitionCommand,
  createTransactionWriteCommand,
} from "../../../../src/lib/app/transactions/transaction-service";
import { transitionPostingState, transitionTransactionState } from "../../../../src/lib/app/transactions/transaction-state";

const balancedPostings = [
  { id: "posting-debit", accountId: "account-cash", amount: "30.00", direction: "DEBIT", status: "CLEARED", expectedVersion: 1 },
  { id: "posting-credit", accountId: "account-expense", amount: "30.00", direction: "CREDIT", status: "CLEARED", expectedVersion: 2 },
] as const;

describe("transaction write commands", () => {
  it("validates financial input and emits a declarative atomic create command", () => {
    const command = createTransactionWriteCommand({
      userId: "user-1",
      idempotencyKey: "create-transaction-1",
      transaction: {
        id: "transaction-1",
        kind: "EXPENSE",
        state: "POSTED",
        amount: "30.00",
        currency: "LKR",
        effectiveDate: "2026-08-29",
        expectedVersion: 0,
      },
      postings: balancedPostings,
    });

    expect(command).toMatchObject({
      header: { id: "transaction-1", userId: "user-1", amount: "30.00" },
      postings: [
        { id: "posting-debit", amount: "30.00" },
        { id: "posting-credit", amount: "30.00" },
      ],
      compareAndSet: [{ aggregate: "transaction", id: "transaction-1", expectedVersion: 0 }],
      audit: { action: "transaction.created", entityId: "transaction-1" },
      outbox: { type: "transaction.created", aggregateId: "transaction-1" },
    });
    expect(JSON.stringify({ audit: command.audit, outbox: command.outbox })).not.toContain("account-cash");

    expect(() => createTransactionWriteCommand({ ...command, userId: "", idempotencyKey: "" })).toThrow();
    expect(() => createTransactionWriteCommand({
      userId: "user-1",
      idempotencyKey: "bad-amount",
      transaction: { ...command.header, expectedVersion: undefined, amount: "30.0" },
      postings: balancedPostings,
    })).toThrow();
  });

  it("allows only explicit immutable transaction state transitions", () => {
    expect(createTransactionStateTransitionCommand({
      userId: "user-1",
      idempotencyKey: "post-transaction-1",
      transaction: {
        id: "transaction-1",
        kind: "EXPENSE",
        state: "PENDING",
        amount: "30.00",
        currency: "LKR",
        effectiveDate: "2026-08-29",
        expectedVersion: 4,
      },
      nextState: "POSTED",
    }).compareAndSet).toEqual([
      expect.objectContaining({ aggregate: "transaction", id: "transaction-1", expectedVersion: 4, nextState: "POSTED", nextVersion: 5 }),
    ]);

    expect(() => createTransactionStateTransitionCommand({
      userId: "user-1", idempotencyKey: "same", transaction: { id: "transaction-1", kind: "EXPENSE", state: "POSTED", amount: "30.00", currency: "LKR", effectiveDate: "2026-08-29", expectedVersion: 4 }, nextState: "POSTED",
    })).toThrow("same-state");
    expect(() => createTransactionStateTransitionCommand({
      userId: "user-1", idempotencyKey: "terminal", transaction: { id: "transaction-1", kind: "EXPENSE", state: "VOIDED", amount: "30.00", currency: "LKR", effectiveDate: "2026-08-29", expectedVersion: 4 }, nextState: "POSTED",
    })).toThrow("not allowed");
  });

  it("creates a deterministic linked reversal command with compare-and-set descriptors", () => {
    const command = createReversalWriteCommand({
      userId: "user-1",
      idempotencyKey: "reverse-transaction-1",
      source: {
        id: "transaction-1",
        kind: "EXPENSE",
        state: "POSTED",
        version: 4,
        expectedVersion: 4,
        amount: "30.00",
        currency: "LKR",
        effectiveDate: "2026-08-29",
        postings: balancedPostings.map((item) => ({ ...item, version: item.expectedVersion, reversed: false })),
      },
    });

    expect(command.header).toMatchObject({ id: "reversal:transaction-1", replacesTransactionId: "transaction-1", state: "POSTED" });
    expect(command.postings).toEqual([
      expect.objectContaining({ id: "reversal:transaction-1:posting-debit", parentPostingId: "posting-debit", direction: "CREDIT" }),
      expect.objectContaining({ id: "reversal:transaction-1:posting-credit", parentPostingId: "posting-credit", direction: "DEBIT" }),
    ]);
    expect(command.compareAndSet).toEqual(expect.arrayContaining([
      expect.objectContaining({ aggregate: "transaction", id: "transaction-1", expectedVersion: 4, nextState: "REVERSED", nextVersion: 5 }),
      expect.objectContaining({ aggregate: "posting", id: "posting-debit", expectedVersion: 1, reversed: true }),
      expect.objectContaining({ aggregate: "posting", id: "posting-credit", expectedVersion: 2, reversed: true }),
    ]));

    for (const state of ["PENDING", "VOIDED", "REVERSED"] as const) {
      expect(() => createReversalWriteCommand({
        userId: "user-1", idempotencyKey: `reverse-${state}`, source: { ...command.source, state },
      })).toThrow("eligible");
    }
    expect(() => createReversalWriteCommand({
      userId: "user-1", idempotencyKey: "double", source: { ...command.source, postings: command.source.postings.map((item) => ({ ...item, reversed: true })) },
    })).toThrow("eligible");
  });

  it("places idempotency on the transaction header and rejects invalid calendar dates", () => {
    const input = {
      userId: "user-1",
      idempotencyKey: "header-idempotency",
      transaction: {
        id: "transaction-date",
        kind: "EXPENSE",
        state: "POSTED",
        amount: "30.00",
        currency: "LKR",
        effectiveDate: "2026-02-28",
        expectedVersion: 0,
      },
      postings: balancedPostings,
    };

    expect(createTransactionWriteCommand(input).header.idempotencyKey).toBe("header-idempotency");
    expect(() => createTransactionWriteCommand({
      ...input,
      transaction: { ...input.transaction, effectiveDate: "2026-99-99" },
    })).toThrow();
    expect(() => createTransactionWriteCommand({
      ...input,
      transaction: { ...input.transaction, effectiveDate: "2026-02-29" },
    })).toThrow();
  });

  it("emits real immutable header state patches and authoritative audit metadata", () => {
    const command = createTransactionStateTransitionCommand({
      userId: "user-1",
      idempotencyKey: "post-header",
      transaction: {
        id: "transaction-1",
        kind: "EXPENSE",
        state: "PENDING",
        amount: "30.00",
        currency: "LKR",
        effectiveDate: "2026-08-29",
        expectedVersion: 4,
      },
      nextState: "POSTED",
    });

    expect(command.header).toEqual({ operation: "PATCH", id: "transaction-1", userId: "user-1", state: "POSTED", expectedVersion: 4, nextVersion: 5 });
    expect(command.compareAndSet).toEqual([
      expect.objectContaining({ aggregate: "transaction", id: "transaction-1", userId: "user-1", expectedVersion: 4, nextVersion: 5, nextState: "POSTED" }),
    ]);
    expect(command.audit.payload).toEqual({ transactionId: "transaction-1", previousState: "PENDING", nextState: "POSTED", expectedVersion: 4, nextVersion: 5 });
  });

  it("preserves the creation idempotency key while deduplicating transition retries in an atomic outbox descriptor", () => {
    const create = createTransactionWriteCommand({
      userId: "user-1",
      idempotencyKey: "creation-key",
      transaction: {
        id: "transaction-1",
        kind: "EXPENSE",
        state: "PENDING",
        amount: "30.00",
        currency: "LKR",
        effectiveDate: "2026-08-29",
        expectedVersion: 0,
      },
      postings: balancedPostings,
    });
    const transitionInput = {
      userId: "user-1",
      idempotencyKey: "post-request-key",
      transaction: {
        id: "transaction-1",
        kind: "EXPENSE",
        state: "PENDING",
        amount: "30.00",
        currency: "LKR",
        effectiveDate: "2026-08-29",
        expectedVersion: 4,
      },
      nextState: "POSTED" as const,
    };
    const first = createTransactionStateTransitionCommand(transitionInput);
    const retry = createTransactionStateTransitionCommand(transitionInput);

    expect(create.header).toMatchObject({ operation: "CREATE", idempotencyKey: "creation-key" });
    expect(first.header).toEqual({ operation: "PATCH", id: "transaction-1", userId: "user-1", state: "POSTED", expectedVersion: 4, nextVersion: 5 });
    expect(first.header).not.toHaveProperty("idempotencyKey");
    expect(first.outbox).toMatchObject({
      type: "transaction.state_changed",
      idempotencyKey: "post-request-key",
      idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: "post-request-key" },
    });
    expect(retry).toEqual(first);
    expect(first.header.operation).toBe("PATCH");
  });

  it("requires matching reversal versions and guards every parent posting with user/version/reversed CAS", () => {
    const source = {
      id: "transaction-1",
      kind: "EXPENSE",
      state: "POSTED",
      version: 4,
      expectedVersion: 4,
      amount: "30.00",
      currency: "LKR",
      effectiveDate: "2026-08-29",
      postings: balancedPostings.map((item) => ({ ...item, version: item.expectedVersion, reversed: false })),
    };

    const command = createReversalWriteCommand({ userId: "user-1", idempotencyKey: "reversal-cas", source });
    expect(command.compareAndSet).toEqual(expect.arrayContaining([
      expect.objectContaining({ aggregate: "posting", id: "posting-debit", userId: "user-1", expectedVersion: 1, expectedReversed: false, nextVersion: 2, reversed: true }),
      expect.objectContaining({ aggregate: "posting", id: "posting-credit", userId: "user-1", expectedVersion: 2, expectedReversed: false, nextVersion: 3, reversed: true }),
    ]));
    expect(() => createReversalWriteCommand({
      userId: "user-1", idempotencyKey: "stale-reversal", source: { ...source, expectedVersion: 3 },
    })).toThrow("stale");
  });

  it("rejects all terminal transaction and posting transition paths", () => {
    for (const terminal of ["VOIDED", "REVERSED", "AMENDED"] as const) {
      for (const next of ["PENDING", "POSTED", "VOIDED", "REVERSED", "AMENDED"] as const) {
        expect(() => transitionTransactionState(terminal, next, 3)).toThrow();
      }
    }
    for (const terminal of ["CLEARED", "FAILED", "CANCELLED"] as const) {
      for (const next of ["PENDING", "CLEARED", "FAILED", "CANCELLED"] as const) {
        expect(() => transitionPostingState(terminal, next, 3)).toThrow();
      }
    }
  });
});
