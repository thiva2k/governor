import "server-only";

import { createHash } from "node:crypto";

import { Prisma, PrismaClient } from "../../generated/prisma/client";
import {
  createImportCommitCommand,
  createImportPreview,
  persistImportRowWithDedupeClaimInTransaction,
} from "../app/import/import-service";
import { createImportBatchTransitionCommand, createImportRowDecisionCommand } from "../app/import/import-lifecycle";
import { createImportMapping, type ImportMapping } from "../app/import/import-mapper";
import { createReversalWriteCommand, createTransactionWriteCommand, type AtomicTransactionWriteCommand, type ReversalTransactionWriteCommand } from "../app/transactions/transaction-service";
import { getPrisma } from "../prisma";

interface PreviewRequest {
  readonly userId: string;
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly csv: string;
  readonly mapping: ImportMapping;
}

interface ConflictDecisionRequest {
  readonly userId: string;
  readonly batchId: string;
  readonly rowId: string;
  readonly expectedVersion: number;
  readonly decision: "skip" | "replace" | "keep_existing" | "merge_metadata";
  readonly idempotencyKey: string;
}

type TransactionClient = Prisma.TransactionClient;

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function instant(): string {
  return new Date().toISOString();
}

function localDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function isUniqueConstraint(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { readonly code?: unknown }).code === "P2002";
}

function objectPayload(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isExactDecisionRetry(event: { readonly userId: string | null; readonly type: string; readonly aggregateId: string; readonly payload: unknown }, request: ConflictDecisionRequest): boolean {
  const payload = objectPayload(event.payload);
  return event.userId === request.userId
    && event.type === "import.conflict_decided"
    && event.aggregateId === request.rowId
    && payload?.decision === request.decision
    && payload.expectedVersion === request.expectedVersion;
}

function assertDecisionIdempotency(event: { readonly userId: string | null; readonly type: string; readonly aggregateId: string; readonly payload: unknown } | null, request: ConflictDecisionRequest): boolean {
  if (event === null) return false;
  if (isExactDecisionRetry(event, request)) return true;
  throw new RangeError("Import conflict idempotency key is already used for a different decision");
}

async function persistCreatedTransaction(transaction: TransactionClient, command: AtomicTransactionWriteCommand, source: "IMPORT"): Promise<string> {
  if (command.header.operation !== "CREATE") throw new RangeError("Import transaction must be created");
  const header = command.header;
  await transaction.transaction.create({
    data: {
      id: header.id,
      userId: header.userId,
      kind: header.kind,
      state: header.state,
      amount: header.amount,
      currency: header.currency,
      effectiveDate: new Date(`${header.effectiveDate}T00:00:00.000Z`),
      source,
      idempotencyKey: header.idempotencyKey,
      ...(header.replacesTransactionId === undefined ? {} : { replacesTransactionId: header.replacesTransactionId }),
    },
  });
  await transaction.transactionPosting.createMany({
    data: command.postings.map((posting) => ({
      id: posting.id,
      userId: header.userId,
      transactionId: header.id,
      accountId: posting.accountId,
      amount: posting.amount,
      direction: posting.direction,
      status: posting.status,
      effectiveDate: new Date(`${header.effectiveDate}T00:00:00.000Z`),
      source,
      ...(posting.merchant === undefined ? {} : { merchant: posting.merchant }),
      ...(posting.notes === undefined ? {} : { notes: posting.notes }),
      ...(posting.parentPostingId === undefined ? {} : { parentPostingId: posting.parentPostingId }),
    })),
  });
  await transaction.auditLog.create({ data: { userId: header.userId, entityType: "Transaction", entityId: header.id, action: command.audit.action, data: command.audit.payload } });
  await transaction.outboxEvent.create({ data: { userId: header.userId, type: command.outbox.type, aggregateType: "Transaction", aggregateId: header.id, idempotencyKey: command.outbox.idempotencyKey, payload: command.outbox.payload } });
  return header.id;
}

async function persistReversal(transaction: TransactionClient, command: ReversalTransactionWriteCommand): Promise<string> {
  const sourceCas = command.compareAndSet.find((candidate) => candidate.aggregate === "transaction");
  if (sourceCas === undefined) throw new RangeError("Import replacement reversal is missing its transaction CAS");
  const sourceUpdate = await transaction.transaction.updateMany({
    where: { id: sourceCas.id, userId: sourceCas.userId, state: "POSTED", version: sourceCas.expectedVersion },
    data: { state: sourceCas.nextState, version: sourceCas.nextVersion, reversedAt: new Date() },
  });
  if (sourceUpdate.count !== 1) throw new RangeError("Import replacement source transaction is stale");
  for (const postingCas of command.compareAndSet.filter((candidate) => candidate.aggregate === "posting")) {
    const postingUpdate = await transaction.transactionPosting.updateMany({
      where: { id: postingCas.id, userId: postingCas.userId, version: postingCas.expectedVersion, reversed: postingCas.expectedReversed },
      data: { reversed: postingCas.reversed, version: postingCas.nextVersion },
    });
    if (postingUpdate.count !== 1) throw new RangeError("Import replacement source posting is stale");
  }
  const header = command.header;
  if (header.operation !== "CREATE") throw new RangeError("Import replacement reversal must create a transaction");
  const reversalId = stableUuid(`import-reversal:${command.source.id}`);
  await transaction.transaction.create({
    data: {
      id: reversalId,
      userId: header.userId,
      kind: header.kind,
      state: header.state,
      amount: header.amount,
      currency: header.currency,
      effectiveDate: new Date(`${header.effectiveDate}T00:00:00.000Z`),
      source: "IMPORT",
      idempotencyKey: header.idempotencyKey,
      replacesTransactionId: command.source.id,
    },
  });
  await transaction.transactionPosting.createMany({
    data: command.postings.map((posting) => ({
      id: stableUuid(`import-reversal-posting:${command.source.id}:${posting.id}`),
      userId: header.userId,
      transactionId: reversalId,
      accountId: posting.accountId,
      amount: posting.amount,
      direction: posting.direction,
      status: posting.status,
      effectiveDate: new Date(`${header.effectiveDate}T00:00:00.000Z`),
      source: "IMPORT",
      ...(posting.merchant === undefined ? {} : { merchant: posting.merchant }),
      ...(posting.notes === undefined ? {} : { notes: posting.notes }),
      ...(posting.parentPostingId === undefined ? {} : { parentPostingId: posting.parentPostingId }),
    })),
  });
  await transaction.auditLog.create({ data: { userId: header.userId, entityType: "Transaction", entityId: reversalId, action: command.audit.action, data: { ...command.audit.payload, transactionId: reversalId } } });
  await transaction.outboxEvent.create({ data: { userId: header.userId, type: command.outbox.type, aggregateType: "Transaction", aggregateId: reversalId, idempotencyKey: command.outbox.idempotencyKey, payload: { ...command.outbox.payload, transactionId: reversalId } } });
  return reversalId;
}

function createReplacementTransactionCommand(input: { readonly userId: string; readonly idempotencyKey: string; readonly row: { readonly id: string; readonly amount: { toFixed(digits: number): string }; readonly effectiveDate: Date; readonly merchant?: string | null; readonly description?: string | null }; readonly targetAccountId: string; readonly counterAccountId: string }) {
  const signedAmount = input.row.amount.toFixed(2);
  const expense = signedAmount.startsWith("-");
  const amount = expense ? signedAmount.slice(1) : signedAmount;
  const transactionId = stableUuid(`import-replacement:${input.row.id}`);
  const debitAccountId = expense ? input.counterAccountId : input.targetAccountId;
  const creditAccountId = expense ? input.targetAccountId : input.counterAccountId;
  const metadata = {
    ...(input.row.merchant === undefined || input.row.merchant === null ? {} : { merchant: input.row.merchant }),
    ...(input.row.description === undefined || input.row.description === null ? {} : { notes: input.row.description }),
  };
  return createTransactionWriteCommand({
    userId: input.userId,
    idempotencyKey: `import-replacement:${createHash("sha256").update(`${input.idempotencyKey}:${input.row.id}`, "utf8").digest("hex")}`,
    transaction: { id: transactionId, kind: expense ? "EXPENSE" : "INCOME", state: "POSTED", amount, currency: "LKR", effectiveDate: localDate(input.row.effectiveDate), expectedVersion: 0 },
    postings: [
      { id: stableUuid(`import-replacement-debit:${input.row.id}`), accountId: debitAccountId, amount, direction: "DEBIT", status: "CLEARED", expectedVersion: 0, ...metadata },
      { id: stableUuid(`import-replacement-credit:${input.row.id}`), accountId: creditAccountId, amount, direction: "CREDIT", status: "CLEARED", expectedVersion: 0, ...metadata },
    ],
  });
}

export function createImportWorkflow(prisma: PrismaClient = getPrisma()) {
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
      try {
        await prisma.$transaction(async (transaction) => {
          await transaction.importBatch.create({ data: { id: batchId, userId: request.userId, provider: "MANUAL", state: "CREATED", idempotencyKey: request.idempotencyKey, uploadDigest: createHash("sha256").update(request.csv, "utf8").digest("hex"), mapping: request.mapping as never, effectiveLocalDate: new Date(`${effectiveLocalDate}T00:00:00.000Z`) } });
          for (const row of preview.rows) {
            await persistImportRowWithDedupeClaimInTransaction(transaction, {
              id: row.id, userId: request.userId, importBatchId: batchId, accountId: request.accountId, idempotencyKey: `${request.idempotencyKey}:${row.id}`, dedupeKey: row.dedupeKey, fingerprint: row.fallbackKey, amount: row.amount, effectiveDate: row.effectiveDate, raw: row.raw,
              ...(row.primaryKey === undefined ? {} : { primaryKey: row.primaryKey }),
              ...(row.providerTransactionId === undefined ? {} : { providerTransactionId: row.providerTransactionId }),
              ...(row.merchant === undefined ? {} : { merchant: row.merchant }),
              ...(row.description === undefined ? {} : { description: row.description }),
            });
          }
          let batch: { id: string; userId: string; state: "CREATED" | "PARSED" | "REVIEWING" | "COMMITTED" | "FAILED"; version: number } = { id: batchId, userId: request.userId, state: "CREATED", version: 0 };
          for (const nextState of ["PARSED", "REVIEWING"] as const) {
            const transition = createImportBatchTransitionCommand({ userId: request.userId, batch, expectedVersion: batch.version, nextState, idempotencyKey: `${request.idempotencyKey}:${nextState.toLowerCase()}`, occurredAt: instant() });
            const update = await transaction.importBatch.updateMany({ where: { id: batchId, userId: request.userId, state: batch.state, version: batch.version }, data: { state: transition.batch.nextState, version: transition.batch.nextVersion } });
            if (update.count !== 1) throw new RangeError("Import batch changed during preview");
            await transaction.auditLog.create({ data: { userId: request.userId, entityType: transition.audit.entityType, entityId: batchId, action: transition.audit.action, data: transition.audit.data } });
            await transaction.outboxEvent.create({ data: { userId: request.userId, type: transition.outbox.type, aggregateType: transition.outbox.aggregateType, aggregateId: batchId, expectedState: transition.outbox.expectedState, idempotencyKey: transition.outbox.idempotencyKey, payload: transition.outbox.payload } });
            batch = { id: batchId, userId: request.userId, state: transition.batch.nextState, version: transition.batch.nextVersion };
          }
        });
      } catch (error) {
        if (!isUniqueConstraint(error)) throw error;
        const retry = await prisma.importBatch.findUnique({ where: { idempotencyKey: request.idempotencyKey }, select: { id: true, userId: true } });
        if (retry === null || retry.userId !== request.userId) throw new RangeError("Import idempotency key is unavailable");
        return { batchId: retry.id };
      }
      return { batchId: preview.batchId };
    },
    async decideConflict(input: ConflictDecisionRequest) {
      const existing = await prisma.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { userId: true, type: true, aggregateId: true, payload: true } });
      if (assertDecisionIdempotency(existing, input)) return;
      const row = await prisma.importRow.findFirst({ where: { id: input.rowId, importBatchId: input.batchId, importBatch: { userId: input.userId } }, include: { importBatch: { select: { id: true, userId: true, state: true, version: true } } } });
      if (row === null) throw new RangeError("Import row is unavailable");
      const command = createImportRowDecisionCommand({ userId: input.userId, batch: row.importBatch, row: { id: row.id, importBatchId: row.importBatchId, state: row.state, version: row.version, userLocked: row.userLocked, ...(row.primaryKey === null ? {} : { primaryKey: row.primaryKey }), fallbackKey: row.fingerprint }, expectedVersion: input.expectedVersion, decision: input.decision, idempotencyKey: input.idempotencyKey, occurredAt: instant() });
      await prisma.$transaction(async (transaction) => {
        const concurrent = await transaction.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { userId: true, type: true, aggregateId: true, payload: true } });
        if (assertDecisionIdempotency(concurrent, input)) return;
        let importedTransactionId: string | undefined;
        if (input.decision === "replace" || input.decision === "merge_metadata") {
          if (row.accountId === null) throw new RangeError("Import conflict has no target account");
          const claimed = await transaction.importRow.findFirst({ where: { id: { not: row.id }, accountId: row.accountId, provider: row.provider, dedupeClaimKey: row.dedupeKey, importBatch: { userId: input.userId } }, select: { id: true, version: true, importedTransactionId: true }, orderBy: { createdAt: "asc" } });
          if (claimed === null) throw new RangeError("Import conflict has no claimed row to resolve");
          if (input.decision === "replace") {
            if (claimed.importedTransactionId === null) throw new RangeError("Only an imported row can be replaced");
            const source = await transaction.transaction.findFirst({ where: { id: claimed.importedTransactionId, userId: input.userId }, select: { id: true, kind: true, state: true, version: true, amount: true, currency: true, effectiveDate: true, postings: { select: { id: true, accountId: true, amount: true, direction: true, status: true, version: true, reversed: true } } } });
            if (source === null) throw new RangeError("Import conflict source transaction is unavailable");
            const reversal = createReversalWriteCommand({ userId: input.userId, idempotencyKey: `import-reversal:${input.idempotencyKey}`, source: { id: source.id, kind: source.kind, state: source.state, version: source.version, expectedVersion: source.version, amount: source.amount.toFixed(2), currency: source.currency, effectiveDate: localDate(source.effectiveDate), postings: source.postings.map((posting) => ({ id: posting.id, accountId: posting.accountId, amount: posting.amount.toFixed(2), direction: posting.direction, status: posting.status, version: posting.version, expectedVersion: posting.version, reversed: posting.reversed })) } });
            await persistReversal(transaction, reversal);
            const counter = await transaction.financialAccount.findFirst({ where: { userId: input.userId, accountType: "OTHER" }, select: { id: true } });
            if (counter === null || counter.id === row.accountId) throw new RangeError("Import replacement clearing context is unavailable");
            importedTransactionId = await persistCreatedTransaction(transaction, createReplacementTransactionCommand({ userId: input.userId, idempotencyKey: input.idempotencyKey, row, targetAccountId: row.accountId, counterAccountId: counter.id }), "IMPORT");
          } else {
            const metadata = await transaction.importRow.updateMany({ where: { id: claimed.id, version: claimed.version, importBatch: { userId: input.userId } }, data: { merchant: row.merchant, description: row.description, version: { increment: 1 } } });
            if (metadata.count !== 1) throw new RangeError("Import metadata conflict changed before merge");
            importedTransactionId = claimed.importedTransactionId ?? undefined;
          }
        }
        const update = await transaction.importRow.updateMany({ where: { id: command.row.id, importBatchId: input.batchId, state: command.row.expectedState, version: command.row.expectedVersion, importBatch: { userId: input.userId } }, data: { state: command.row.nextState, userLocked: true, conflictDecision: input.decision.toUpperCase() as "SKIP" | "REPLACE" | "KEEP_EXISTING" | "MERGE_METADATA", version: command.row.nextVersion, ...(importedTransactionId === undefined ? {} : { importedTransactionId }) } });
        if (update.count !== 1) throw new RangeError("Import row version is stale");
        await transaction.auditLog.create({ data: { userId: input.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
        await transaction.outboxEvent.create({ data: { userId: input.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, payload: command.outbox.payload } });
      });
    },
    async commit(input: { readonly userId: string; readonly batchId: string; readonly expectedVersion: number; readonly rowIds: readonly string[]; readonly idempotencyKey: string }) {
      const batch = await prisma.importBatch.findFirst({ where: { id: input.batchId, userId: input.userId }, include: { rows: true } });
      if (batch === null || batch.rows.length === 0) throw new RangeError("Import batch is unavailable");
      const retry = await prisma.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { userId: true, aggregateId: true, type: true } });
      if (retry !== null) {
        if (retry.userId === input.userId && retry.aggregateId === batch.id && retry.type === "import.batch_committed") return;
        throw new RangeError("Import idempotency key is unavailable");
      }
      if (batch.version !== input.expectedVersion) throw new RangeError("Import batch version is stale");
      const targetId = batch.rows[0]?.accountId;
      if (targetId === null || targetId === undefined || batch.rows.some((row) => row.accountId !== targetId)) throw new RangeError("Import batch has no single target account");
      const [target, counter] = await Promise.all([prisma.financialAccount.findFirst({ where: { id: targetId, userId: input.userId }, select: { id: true, userId: true } }), prisma.financialAccount.findFirst({ where: { userId: input.userId, accountType: "OTHER" }, select: { id: true, userId: true } })]);
      if (target === null || counter === null || target.id === counter.id) throw new RangeError("Import clearing context is unavailable");
      const command = createImportCommitCommand({ userId: input.userId, batch: { id: batch.id, userId: batch.userId, state: batch.state, version: batch.version }, preview: { batchId: batch.id, accountId: target.id, rows: batch.rows.map((row) => ({ id: row.id, state: row.state === "PARSED" || row.state === "USER_LOCKED" ? row.state : "CONFLICT", amount: row.amount.toFixed(2), effectiveDate: localDate(row.effectiveDate), ...(row.merchant === null ? {} : { merchant: row.merchant }), ...(row.description === null ? {} : { description: row.description }) })) }, selectedRowIds: input.rowIds, expectedVersion: input.expectedVersion, idempotencyKey: input.idempotencyKey, occurredAt: instant(), accounts: { target, counter } });
      await prisma.$transaction(async (transaction) => {
        const existing = await transaction.outboxEvent.findUnique({ where: { idempotencyKey: command.outbox.idempotencyKey }, select: { userId: true, aggregateId: true, type: true } });
        if (existing !== null) {
          if (existing.userId === input.userId && existing.aggregateId === batch.id && existing.type === "import.batch_committed") return;
          throw new RangeError("Import idempotency key is unavailable");
        }
        const batchUpdate = await transaction.importBatch.updateMany({ where: { id: batch.id, userId: input.userId, state: command.batch.expectedState, version: command.batch.expectedVersion }, data: { state: command.batch.nextState, version: command.batch.nextVersion } });
        if (batchUpdate.count !== 1) throw new RangeError("Import batch version is stale");
        for (const descriptor of command.transactions) await persistCreatedTransaction(transaction, descriptor, "IMPORT");
        for (const [index, row] of command.rows.entries()) {
          const descriptor = command.transactions[index];
          if (descriptor === undefined || descriptor.header.operation !== "CREATE") throw new RangeError("Import row has no created transaction");
          const update = await transaction.importRow.updateMany({ where: { id: row.id, importBatchId: batch.id, state: row.expectedState, version: row.expectedVersion, importBatch: { userId: input.userId } }, data: { state: row.nextState, version: row.nextVersion, importedTransactionId: descriptor.header.id } });
          if (update.count !== 1) throw new RangeError("Import row version is stale");
        }
        await transaction.auditLog.create({ data: { userId: input.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
        await transaction.outboxEvent.create({ data: { userId: input.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, effectiveLocalDate: new Date(`${command.outbox.effectiveLocalDate}T00:00:00.000Z`), payload: command.outbox.payload } });
      });
    },
  };
}
