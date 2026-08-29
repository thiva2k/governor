import { describe, expect, it } from "vitest";

import {
  createImportBatchTransitionCommand,
  createImportRowDecisionCommand,
  reconcilePendingImportRow,
  transitionImportBatch,
} from "../../../../src/lib/app/import/import-lifecycle";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  batch: "33333333-3333-4333-8333-333333333333",
  row: "44444444-4444-4444-8444-444444444444",
} as const;
const occurredAt = "2026-08-29T10:00:00.000Z";

describe("import lifecycle", () => {
  it("allows only forward batch transitions and nonterminal failure through versioned CAS", () => {
    expect(transitionImportBatch({ state: "CREATED", nextState: "PARSED", version: 4, expectedVersion: 4 })).toEqual({ state: "PARSED", version: 5 });
    expect(transitionImportBatch({ state: "PARSED", nextState: "REVIEWING", version: 4, expectedVersion: 4 })).toEqual({ state: "REVIEWING", version: 5 });
    expect(transitionImportBatch({ state: "REVIEWING", nextState: "COMMITTED", version: 4, expectedVersion: 4 })).toEqual({ state: "COMMITTED", version: 5 });
    expect(transitionImportBatch({ state: "PARSED", nextState: "FAILED", version: 4, expectedVersion: 4 })).toEqual({ state: "FAILED", version: 5 });
    for (const state of ["COMMITTED", "FAILED"] as const) {
      expect(() => transitionImportBatch({ state, nextState: "FAILED", version: 4, expectedVersion: 4 })).toThrow("terminal");
    }
    expect(() => transitionImportBatch({ state: "REVIEWING", nextState: "PARSED", version: 4, expectedVersion: 4 })).toThrow("not allowed");
    expect(() => transitionImportBatch({ state: "CREATED", nextState: "PARSED", version: 4, expectedVersion: 3 })).toThrow("stale");
  });

  it("creates owner-scoped CAS decisions and locks user decisions against reparse", () => {
    const batch = { id: ids.batch, userId: ids.owner, state: "PARSED" as const, version: 4 };
    const transition = createImportBatchTransitionCommand({ userId: ids.owner, batch, expectedVersion: 4, nextState: "REVIEWING", idempotencyKey: "review-import-1", occurredAt });
    expect(transition).toMatchObject({ batch: { id: ids.batch, userId: ids.owner, expectedState: "PARSED", expectedVersion: 4, nextState: "REVIEWING", nextVersion: 5 }, audit: { entityType: "ImportBatch", action: "import.batch_reviewing" }, outbox: { idempotencyKey: "review-import-1" } });
    expect(() => createImportBatchTransitionCommand({ userId: ids.otherOwner, batch, expectedVersion: 4, nextState: "REVIEWING", idempotencyKey: "nope", occurredAt })).toThrow("owner");

    const decision = createImportRowDecisionCommand({
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING", version: 5 },
      row: { id: ids.row, importBatchId: ids.batch, state: "CONFLICT", version: 2, userLocked: false },
      expectedVersion: 2,
      decision: "merge_metadata",
      idempotencyKey: "import-row-merge-1",
      occurredAt,
    });
    expect(decision.row).toMatchObject({ userId: ids.owner, expectedState: "CONFLICT", expectedVersion: 2, nextState: "USER_LOCKED", nextVersion: 3, userLocked: true });
    expect(decision.metadataMerge).toMatchObject({ operation: "CAS", fields: ["merchant", "description"] });
    expect(() => createImportRowDecisionCommand({ ...decision.input, row: { ...decision.input.row, userLocked: true } })).toThrow("locked");
  });

  it("reconciles matching pending rows exactly once with row and batch ownership checks", () => {
    const input = {
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING" as const, version: 5 },
      row: { id: ids.row, importBatchId: ids.batch, state: "PENDING_RECONCILIATION" as const, version: 2, userLocked: false, primaryKey: "manual:account:ref-1", fallbackKey: "hash-1" },
      cleared: { primaryKey: "manual:account:ref-1", fallbackKey: "hash-1" },
      idempotencyKey: "import-reconcile-1",
      occurredAt,
    };
    const command = reconcilePendingImportRow(input);
    expect(command.row).toMatchObject({ expectedState: "PENDING_RECONCILIATION", nextState: "IMPORTED", expectedVersion: 2, nextVersion: 3 });
    expect(command.outbox).toMatchObject({ type: "import.row_reconciled", idempotencyKey: "import-reconcile-1" });
    expect(() => reconcilePendingImportRow({ ...input, cleared: { primaryKey: "manual:account:other", fallbackKey: "other" } })).toThrow("match");
    expect(() => reconcilePendingImportRow({ ...input, row: { ...input.row, state: "IMPORTED" } })).toThrow("pending");
  });

  it("requires a primary-key match when present and falls back only when primary is absent", () => {
    const base = {
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING" as const, version: 5 },
      idempotencyKey: "import-reconcile-keys",
      occurredAt,
    };
    expect(() => reconcilePendingImportRow({
      ...base,
      row: { id: ids.row, importBatchId: ids.batch, state: "PENDING_RECONCILIATION", version: 2, userLocked: false, primaryKey: "primary-a", fallbackKey: "fallback-a" },
      cleared: { primaryKey: "primary-b", fallbackKey: "fallback-a" },
    })).toThrow("primary");
    expect(() => reconcilePendingImportRow({
      ...base,
      row: { id: ids.row, importBatchId: ids.batch, state: "PENDING_RECONCILIATION", version: 2, userLocked: false, primaryKey: "primary-a", fallbackKey: "fallback-a" },
      cleared: { fallbackKey: "fallback-a" },
    })).toThrow("primary");
    expect(reconcilePendingImportRow({
      ...base,
      row: { id: ids.row, importBatchId: ids.batch, state: "PENDING_RECONCILIATION", version: 2, userLocked: false, fallbackKey: "fallback-a" },
      cleared: { fallbackKey: "fallback-a" },
    }).row.nextState).toBe("IMPORTED");
    expect(() => reconcilePendingImportRow({
      ...base,
      row: { id: ids.row, importBatchId: ids.batch, state: "PENDING_RECONCILIATION", version: 2, userLocked: false, fallbackKey: "fallback-a" },
      cleared: {},
    })).toThrow("fallback");
  });

  it("rejects malformed lifecycle identifiers, enums, keys, versions, and instants before descriptors", () => {
    const valid = {
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "PARSED" as const, version: 4 },
      expectedVersion: 4,
      nextState: "REVIEWING" as const,
      idempotencyKey: "valid-import-transition",
      occurredAt,
    };
    for (const invalid of [
      { ...valid, userId: "not-a-uuid" },
      { ...valid, batch: { ...valid.batch, id: "not-a-uuid" } },
      { ...valid, nextState: "ARCHIVED" },
      { ...valid, expectedVersion: -1 },
      { ...valid, idempotencyKey: "" },
      { ...valid, idempotencyKey: "unsafe key with spaces" },
      { ...valid, occurredAt: "2026-08-29" },
    ]) {
      expect(() => createImportBatchTransitionCommand(invalid)).toThrow();
    }
    expect(() => createImportRowDecisionCommand({
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING", version: 5 },
      row: { id: ids.row, importBatchId: ids.batch, state: "CONFLICT", version: 2, userLocked: false },
      expectedVersion: 2,
      decision: "destroy" as never,
      idempotencyKey: "decision-validation",
      occurredAt,
    })).toThrow();
  });
});
