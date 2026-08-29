import { z } from "zod";

export type ImportBatchState = "CREATED" | "PARSED" | "REVIEWING" | "COMMITTED" | "FAILED";
export type ImportRowState = "PARSED" | "PENDING_RECONCILIATION" | "CONFLICT" | "USER_LOCKED" | "IMPORTED" | "SKIPPED";
export type ImportConflictDecision = "skip" | "replace" | "keep_existing" | "merge_metadata";

const uuid = z.uuid();
const version = z.number().int().nonnegative();
const instant = z.iso.datetime({ offset: true });
const idempotencyKey = z.string().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9:_-]*$/);
const batchState = z.enum(["CREATED", "PARSED", "REVIEWING", "COMMITTED", "FAILED"]);
const rowState = z.enum(["PARSED", "PENDING_RECONCILIATION", "CONFLICT", "USER_LOCKED", "IMPORTED", "SKIPPED"]);
const decision = z.enum(["skip", "replace", "keep_existing", "merge_metadata"]);
const boundedKey = z.string().min(1).max(512);
const batchSnapshot = z.strictObject({ id: uuid, userId: uuid, state: batchState, version });
const rowSnapshot = z.strictObject({ id: uuid, importBatchId: uuid, state: rowState, version, userLocked: z.boolean(), primaryKey: boundedKey.optional(), fallbackKey: boundedKey.optional() });
const batchTransitionInput = z.strictObject({ userId: uuid, batch: batchSnapshot, expectedVersion: version, nextState: batchState, idempotencyKey, occurredAt: instant });
const rowDecisionInput = z.strictObject({ userId: uuid, batch: batchSnapshot, row: rowSnapshot, expectedVersion: version, decision, idempotencyKey, occurredAt: instant });
const reconciliationInput = z.strictObject({ userId: uuid, batch: batchSnapshot, row: rowSnapshot, cleared: z.strictObject({ primaryKey: boundedKey.optional(), fallbackKey: boundedKey.optional() }), idempotencyKey, occurredAt: instant });

export function transitionImportBatch(input: unknown): { readonly state: ImportBatchState; readonly version: number } {
  const command = z.strictObject({ state: batchState, nextState: batchState, version, expectedVersion: version }).parse(input);
  if (command.version !== command.expectedVersion) throw new RangeError("Import batch transition is stale");
  if (command.state === "COMMITTED" || command.state === "FAILED") throw new RangeError("Import batch is terminal");
  const allowed = command.nextState === "FAILED" || (command.state === "CREATED" && command.nextState === "PARSED") || (command.state === "PARSED" && command.nextState === "REVIEWING") || (command.state === "REVIEWING" && command.nextState === "COMMITTED");
  if (!allowed) throw new RangeError("Import batch transition is not allowed");
  return Object.freeze({ state: command.nextState, version: command.version + 1 });
}

export function createImportBatchTransitionCommand(input: unknown) {
  const command = batchTransitionInput.parse(input);
  assertOwner(command.userId, command.batch.userId);
  const transition = transitionImportBatch({ state: command.batch.state, nextState: command.nextState, version: command.batch.version, expectedVersion: command.expectedVersion });
  const action = `import.batch_${command.nextState.toLowerCase()}`;
  return Object.freeze({
    batch: { aggregate: "import_batch" as const, id: command.batch.id, userId: command.userId, expectedState: command.batch.state, expectedVersion: command.expectedVersion, nextState: transition.state, nextVersion: transition.version },
    audit: { userId: command.userId, entityType: "ImportBatch", entityId: command.batch.id, action, data: { expectedVersion: command.expectedVersion, nextVersion: transition.version, occurredAt: command.occurredAt } },
    outbox: { userId: command.userId, type: action, aggregateType: "ImportBatch", aggregateId: command.batch.id, expectedState: command.batch.state, idempotencyKey: command.idempotencyKey, effectiveLocalDate: undefined, payload: { nextState: transition.state, occurredAt: command.occurredAt }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}

export function createImportRowDecisionCommand(input: unknown) {
  const command = rowDecisionInput.parse(input);
  assertOwner(command.userId, command.batch.userId);
  if (command.batch.state !== "REVIEWING") throw new RangeError("Import batch is not reviewing");
  if (command.row.importBatchId !== command.batch.id) throw new RangeError("Import row does not belong to batch");
  if (command.row.userLocked) throw new RangeError("Import row is locked");
  if (command.row.state !== "CONFLICT") throw new RangeError("Only conflicting import rows can be decided");
  if (command.row.version !== command.expectedVersion) throw new RangeError("Import row decision is stale");
  return Object.freeze({
    input: command,
    row: { aggregate: "import_row" as const, id: command.row.id, userId: command.userId, importBatchId: command.batch.id, expectedState: "CONFLICT" as const, expectedVersion: command.expectedVersion, nextState: "USER_LOCKED" as const, nextVersion: command.expectedVersion + 1, userLocked: true, decision: command.decision },
    ...(command.decision === "replace" ? { amendment: { operation: "CREATE_REVERSAL_AND_REPLACEMENT" as const } } : {}),
    ...(command.decision === "merge_metadata" ? { metadataMerge: { operation: "CAS" as const, fields: ["merchant", "description"] as const } } : {}),
    audit: { userId: command.userId, entityType: "ImportRow", entityId: command.row.id, action: "import.conflict_decided", data: { decision: command.decision, expectedVersion: command.expectedVersion, nextVersion: command.expectedVersion + 1, occurredAt: command.occurredAt } },
    outbox: { userId: command.userId, type: "import.conflict_decided", aggregateType: "ImportRow", aggregateId: command.row.id, expectedState: "CONFLICT", idempotencyKey: command.idempotencyKey, payload: { decision: command.decision, expectedVersion: command.expectedVersion, occurredAt: command.occurredAt }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}

export function reconcilePendingImportRow(input: unknown) {
  const command = reconciliationInput.parse(input);
  assertOwner(command.userId, command.batch.userId);
  if (command.row.importBatchId !== command.batch.id) throw new RangeError("Import row does not belong to batch");
  if (command.row.state !== "PENDING_RECONCILIATION") throw new RangeError("Import row is not pending reconciliation");
  if (command.row.primaryKey !== undefined) {
    if (command.cleared.primaryKey !== command.row.primaryKey) throw new RangeError("Cleared row primary key does not match import row");
  } else if (command.row.fallbackKey === undefined || command.cleared.fallbackKey !== command.row.fallbackKey) {
    throw new RangeError("Cleared row fallback key does not match import row");
  }
  return Object.freeze({
    row: { aggregate: "import_row" as const, id: command.row.id, userId: command.userId, importBatchId: command.batch.id, expectedState: "PENDING_RECONCILIATION" as const, expectedVersion: command.row.version, nextState: "IMPORTED" as const, nextVersion: command.row.version + 1 },
    audit: { userId: command.userId, entityType: "ImportRow", entityId: command.row.id, action: "import.row_reconciled", data: { expectedVersion: command.row.version, nextVersion: command.row.version + 1, occurredAt: command.occurredAt } },
    outbox: { userId: command.userId, type: "import.row_reconciled", aggregateType: "ImportRow", aggregateId: command.row.id, expectedState: "PENDING_RECONCILIATION", idempotencyKey: command.idempotencyKey, payload: { occurredAt: command.occurredAt }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}

function assertOwner(requestUserId: string, snapshotUserId: string): void {
  if (requestUserId !== snapshotUserId) throw new RangeError("Import command owner mismatch");
}
