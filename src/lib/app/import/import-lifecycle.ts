export type ImportBatchState = "CREATED" | "PARSED" | "REVIEWING" | "COMMITTED" | "FAILED";
export type ImportRowState = "PARSED" | "PENDING_RECONCILIATION" | "CONFLICT" | "USER_LOCKED" | "IMPORTED" | "SKIPPED";
export type ImportConflictDecision = "skip" | "replace" | "keep_existing" | "merge_metadata";

interface BatchSnapshot { readonly id: string; readonly userId: string; readonly state: ImportBatchState; readonly version: number; }
interface RowSnapshot { readonly id: string; readonly importBatchId: string; readonly state: ImportRowState; readonly version: number; readonly userLocked: boolean; readonly primaryKey?: string; readonly fallbackKey?: string; }

export function transitionImportBatch(input: { readonly state: ImportBatchState; readonly nextState: ImportBatchState; readonly version: number; readonly expectedVersion: number }): { readonly state: ImportBatchState; readonly version: number } {
  if (input.version !== input.expectedVersion) throw new RangeError("Import batch transition is stale");
  if (input.state === "COMMITTED" || input.state === "FAILED") throw new RangeError("Import batch is terminal");
  const allowed = input.nextState === "FAILED" || (input.state === "CREATED" && input.nextState === "PARSED") || (input.state === "PARSED" && input.nextState === "REVIEWING") || (input.state === "REVIEWING" && input.nextState === "COMMITTED");
  if (!allowed) throw new RangeError("Import batch transition is not allowed");
  return Object.freeze({ state: input.nextState, version: input.version + 1 });
}

export function createImportBatchTransitionCommand(input: { readonly userId: string; readonly batch: BatchSnapshot; readonly expectedVersion: number; readonly nextState: ImportBatchState; readonly idempotencyKey: string }) {
  assertOwner(input.userId, input.batch.userId);
  const transition = transitionImportBatch({ state: input.batch.state, nextState: input.nextState, version: input.batch.version, expectedVersion: input.expectedVersion });
  const action = `import.batch_${input.nextState.toLowerCase()}` as const;
  return Object.freeze({
    batch: { aggregate: "import_batch" as const, id: input.batch.id, userId: input.userId, expectedState: input.batch.state, expectedVersion: input.expectedVersion, nextState: transition.state, nextVersion: transition.version },
    audit: { userId: input.userId, entityType: "ImportBatch", entityId: input.batch.id, action, data: { expectedVersion: input.expectedVersion, nextVersion: transition.version } },
    outbox: { userId: input.userId, type: action, aggregateType: "ImportBatch", aggregateId: input.batch.id, expectedState: input.batch.state, idempotencyKey: input.idempotencyKey, effectiveLocalDate: undefined, payload: { nextState: transition.state }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: input.idempotencyKey } },
  });
}

export function createImportRowDecisionCommand(input: { readonly userId: string; readonly batch: BatchSnapshot; readonly row: RowSnapshot; readonly expectedVersion: number; readonly decision: ImportConflictDecision; readonly idempotencyKey: string }) {
  assertOwner(input.userId, input.batch.userId);
  if (input.batch.state !== "REVIEWING") throw new RangeError("Import batch is not reviewing");
  if (input.row.importBatchId !== input.batch.id) throw new RangeError("Import row does not belong to batch");
  if (input.row.userLocked) throw new RangeError("Import row is locked");
  if (input.row.state !== "CONFLICT") throw new RangeError("Only conflicting import rows can be decided");
  if (input.row.version !== input.expectedVersion) throw new RangeError("Import row decision is stale");
  return Object.freeze({
    input,
    row: { aggregate: "import_row" as const, id: input.row.id, userId: input.userId, importBatchId: input.batch.id, expectedState: "CONFLICT" as const, expectedVersion: input.expectedVersion, nextState: "USER_LOCKED" as const, nextVersion: input.expectedVersion + 1, userLocked: true, decision: input.decision },
    ...(input.decision === "replace" ? { amendment: { operation: "CREATE_REVERSAL_AND_REPLACEMENT" as const } } : {}),
    ...(input.decision === "merge_metadata" ? { metadataMerge: { operation: "CAS" as const, fields: ["merchant", "description"] as const } } : {}),
    audit: { userId: input.userId, entityType: "ImportRow", entityId: input.row.id, action: "import.conflict_decided", data: { decision: input.decision, expectedVersion: input.expectedVersion, nextVersion: input.expectedVersion + 1 } },
    outbox: { userId: input.userId, type: "import.conflict_decided", aggregateType: "ImportRow", aggregateId: input.row.id, expectedState: "CONFLICT", idempotencyKey: input.idempotencyKey, payload: { decision: input.decision }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: input.idempotencyKey } },
  });
}

export function reconcilePendingImportRow(input: { readonly userId: string; readonly batch: BatchSnapshot; readonly row: RowSnapshot; readonly cleared: { readonly primaryKey?: string; readonly fallbackKey?: string }; readonly idempotencyKey: string }) {
  assertOwner(input.userId, input.batch.userId);
  if (input.row.importBatchId !== input.batch.id) throw new RangeError("Import row does not belong to batch");
  if (input.row.state !== "PENDING_RECONCILIATION") throw new RangeError("Import row is not pending reconciliation");
  if ((input.row.primaryKey && input.row.primaryKey !== input.cleared.primaryKey) && (!input.row.fallbackKey || input.row.fallbackKey !== input.cleared.fallbackKey)) throw new RangeError("Cleared row does not match import row");
  return Object.freeze({
    row: { aggregate: "import_row" as const, id: input.row.id, userId: input.userId, importBatchId: input.batch.id, expectedState: "PENDING_RECONCILIATION" as const, expectedVersion: input.row.version, nextState: "IMPORTED" as const, nextVersion: input.row.version + 1 },
    audit: { userId: input.userId, entityType: "ImportRow", entityId: input.row.id, action: "import.row_reconciled", data: { expectedVersion: input.row.version, nextVersion: input.row.version + 1 } },
    outbox: { userId: input.userId, type: "import.row_reconciled", aggregateType: "ImportRow", aggregateId: input.row.id, expectedState: "PENDING_RECONCILIATION", idempotencyKey: input.idempotencyKey, payload: {}, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: input.idempotencyKey } },
  });
}

function assertOwner(requestUserId: string, snapshotUserId: string): void {
  if (!requestUserId || requestUserId !== snapshotUserId) throw new RangeError("Import command owner mismatch");
}
