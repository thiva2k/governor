import "server-only";

import { createHash } from "node:crypto";

import { createImportCommitCommand, createImportPreview } from "../app/import/import-service";
import { createImportBatchTransitionCommand, createImportRowDecisionCommand } from "../app/import/import-lifecycle";
import { createImportMapping, type ImportMapping } from "../app/import/import-mapper";
import { getPrisma } from "../prisma";

interface PreviewRequest { readonly userId: string; readonly accountId: string; readonly idempotencyKey: string; readonly csv: string; readonly mapping: ImportMapping; }

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function instant(): string { return new Date().toISOString(); }

export function createImportWorkflow() {
  const prisma = getPrisma();
  return {
    async preview(request: PreviewRequest) {
      const account = await prisma.financialAccount.findFirst({ where: { id: request.accountId, userId: request.userId }, select: { id: true } });
      if (account === null) throw new RangeError("Import account is unavailable");
      const batchId = stableUuid(`import-batch:${request.userId}:${request.idempotencyKey}`);
      const existing = await prisma.importBatch.findUnique({ where: { idempotencyKey: request.idempotencyKey }, select: { id: true, userId: true } });
      if (existing !== null) {
        if (existing.userId !== request.userId) throw new RangeError("Import idempotency key is unavailable");
        return { batchId: existing.id };
      }
      const existingKeys = await prisma.importRow.findMany({ where: { accountId: request.accountId, importBatch: { userId: request.userId } }, select: { dedupeKey: true } });
      const preview = createImportPreview({ userId: request.userId, accountId: request.accountId, batchId, provider: "MANUAL", idempotencyKey: request.idempotencyKey, text: request.csv, mapping: createImportMapping(request.mapping), existingKeys: existingKeys.map((row) => row.dedupeKey) });
      const effectiveLocalDate = preview.rows.map((row) => row.effectiveDate).sort()[0] ?? new Date().toISOString().slice(0, 10);
      await prisma.$transaction(async (tx) => {
        await tx.importBatch.create({ data: { id: batchId, userId: request.userId, provider: "MANUAL", state: "CREATED", idempotencyKey: request.idempotencyKey, uploadDigest: createHash("sha256").update(request.csv, "utf8").digest("hex"), mapping: request.mapping as never, effectiveLocalDate: new Date(`${effectiveLocalDate}T00:00:00.000Z`) } });
        await tx.importRow.createMany({ data: preview.rows.map((row) => ({ id: row.id, importBatchId: batchId, accountId: request.accountId, provider: "MANUAL", state: row.state, dedupeKey: row.dedupeKey, dedupeClaimKey: row.state === "PARSED" ? row.dedupeKey : null, idempotencyKey: `${request.idempotencyKey}:${row.id}`, providerTransactionId: row.providerTransactionId, primaryKey: row.primaryKey, fingerprint: row.fallbackKey, merchant: row.merchant, description: row.description, amount: row.amount, effectiveDate: new Date(`${row.effectiveDate}T00:00:00.000Z`), raw: row.raw })) });
        let batch: { id: string; userId: string; state: "CREATED" | "PARSED" | "REVIEWING" | "COMMITTED" | "FAILED"; version: number } = { id: batchId, userId: request.userId, state: "CREATED", version: 0 };
        for (const nextState of ["PARSED", "REVIEWING"] as const) {
          const transition = createImportBatchTransitionCommand({ userId: request.userId, batch, expectedVersion: batch.version, nextState, idempotencyKey: `${request.idempotencyKey}:${nextState.toLowerCase()}`, occurredAt: instant() });
          const update = await tx.importBatch.updateMany({ where: { id: batchId, userId: request.userId, state: batch.state, version: batch.version }, data: { state: transition.batch.nextState, version: transition.batch.nextVersion } });
          if (update.count !== 1) throw new RangeError("Import batch changed during preview");
          await tx.auditLog.create({ data: { userId: request.userId, entityType: transition.audit.entityType, entityId: batchId, action: transition.audit.action, data: transition.audit.data } });
          await tx.outboxEvent.create({ data: { userId: request.userId, type: transition.outbox.type, aggregateType: transition.outbox.aggregateType, aggregateId: batchId, expectedState: transition.outbox.expectedState, idempotencyKey: transition.outbox.idempotencyKey, payload: transition.outbox.payload } });
          batch = { id: batchId, userId: request.userId, state: transition.batch.nextState, version: transition.batch.nextVersion };
        }
      });
      return { batchId: preview.batchId };
    },
    async decideConflict(input: { readonly userId: string; readonly batchId: string; readonly rowId: string; readonly expectedVersion: number; readonly decision: "skip" | "replace" | "keep_existing" | "merge_metadata"; readonly idempotencyKey: string }) {
      const row = await prisma.importRow.findFirst({ where: { id: input.rowId, importBatchId: input.batchId, importBatch: { userId: input.userId } }, include: { importBatch: { select: { id: true, userId: true, state: true, version: true } } } });
      if (row === null) throw new RangeError("Import row is unavailable");
      const command = createImportRowDecisionCommand({ userId: input.userId, batch: row.importBatch, row: { id: row.id, importBatchId: row.importBatchId, state: row.state, version: row.version, userLocked: row.userLocked, ...(row.primaryKey === null ? {} : { primaryKey: row.primaryKey }), fallbackKey: row.fingerprint }, expectedVersion: input.expectedVersion, decision: input.decision, idempotencyKey: input.idempotencyKey, occurredAt: instant() });
      await prisma.$transaction(async (tx) => {
        const update = await tx.importRow.updateMany({ where: { id: command.row.id, importBatchId: input.batchId, state: command.row.expectedState, version: command.row.expectedVersion }, data: { state: command.row.nextState, userLocked: true, conflictDecision: input.decision.toUpperCase() as "SKIP" | "REPLACE" | "KEEP_EXISTING" | "MERGE_METADATA", version: command.row.nextVersion } });
        if (update.count !== 1) throw new RangeError("Import row version is stale");
        await tx.auditLog.create({ data: { userId: input.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
        await tx.outboxEvent.create({ data: { userId: input.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, payload: command.outbox.payload } });
      });
    },
    async commit(input: { readonly userId: string; readonly batchId: string; readonly expectedVersion: number; readonly rowIds: readonly string[]; readonly idempotencyKey: string }) {
      const batch = await prisma.importBatch.findFirst({ where: { id: input.batchId, userId: input.userId }, include: { rows: true } });
      if (batch === null || batch.rows.length === 0) throw new RangeError("Import batch is unavailable");
      const targetId = batch.rows[0]?.accountId;
      if (targetId === null || targetId === undefined || batch.rows.some((row) => row.accountId !== targetId)) throw new RangeError("Import batch has no single target account");
      const [target, counter] = await Promise.all([prisma.financialAccount.findFirst({ where: { id: targetId, userId: input.userId }, select: { id: true, userId: true } }), prisma.financialAccount.findFirst({ where: { userId: input.userId, accountType: "OTHER" }, select: { id: true, userId: true } })]);
      if (target === null || counter === null || target.id === counter.id) throw new RangeError("Import clearing context is unavailable");
      const command = createImportCommitCommand({ userId: input.userId, batch: { id: batch.id, userId: batch.userId, state: batch.state, version: batch.version }, preview: { batchId: batch.id, accountId: target.id, rows: batch.rows.map((row) => ({ id: row.id, state: row.state === "PARSED" ? "PARSED" : "CONFLICT", amount: row.amount.toFixed(2), effectiveDate: row.effectiveDate.toISOString().slice(0, 10) })) }, selectedRowIds: input.rowIds, idempotencyKey: input.idempotencyKey, occurredAt: instant(), accounts: { target, counter } });
      await prisma.$transaction(async (tx) => {
        const event = await tx.outboxEvent.findUnique({ where: { idempotencyKey: command.outbox.idempotencyKey }, select: { aggregateId: true } });
        if (event !== null) { if (event.aggregateId !== batch.id) throw new RangeError("Import idempotency key is unavailable"); return; }
        for (const descriptor of command.transactions) {
          if (descriptor.header.operation !== "CREATE") throw new RangeError("Import transaction must be created");
          const header = descriptor.header;
          await tx.transaction.create({ data: { id: header.id, userId: input.userId, kind: header.kind, state: header.state, amount: header.amount, currency: header.currency, effectiveDate: new Date(`${header.effectiveDate}T00:00:00.000Z`), source: "IMPORT", idempotencyKey: header.idempotencyKey } });
          await tx.transactionPosting.createMany({ data: descriptor.postings.map((posting) => ({ id: posting.id, userId: input.userId, transactionId: header.id, accountId: posting.accountId, amount: posting.amount, direction: posting.direction, status: posting.status, effectiveDate: new Date(`${header.effectiveDate}T00:00:00.000Z`), source: "IMPORT" })) });
        }
        const batchUpdate = await tx.importBatch.updateMany({ where: { id: batch.id, userId: input.userId, state: command.batch.expectedState, version: command.batch.expectedVersion }, data: { state: command.batch.nextState, version: command.batch.nextVersion } });
        if (batchUpdate.count !== 1) throw new RangeError("Import batch version is stale");
        for (const row of command.rows) { const update = await tx.importRow.updateMany({ where: { id: row.id, importBatchId: batch.id, state: row.expectedState, version: row.expectedVersion }, data: { state: row.nextState, version: row.nextVersion } }); if (update.count !== 1) throw new RangeError("Import row version is stale"); }
        await tx.auditLog.create({ data: { userId: input.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
        await tx.outboxEvent.create({ data: { userId: input.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, effectiveLocalDate: new Date(`${command.outbox.effectiveLocalDate}T00:00:00.000Z`), payload: command.outbox.payload } });
      });
    },
  };
}
