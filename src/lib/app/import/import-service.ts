import { createHash } from "node:crypto";
import { z } from "zod";

import { createTransactionWriteCommand } from "../transactions/transaction-service";
import { Prisma, PrismaClient } from "../../../generated/prisma/client";
import { parseImportCsv, type ParsedImportRow } from "./import-parser";
import type { ImportMapping } from "./import-mapper";

export interface ImportPreviewRow extends ParsedImportRow {
  readonly id: string;
  readonly state: "PARSED" | "CONFLICT";
  readonly primaryKey?: string;
  readonly fallbackKey: string;
  readonly dedupeKey: string;
}

export interface ImportPreview {
  readonly batchId: string;
  readonly accountId: string;
  readonly rows: readonly ImportPreviewRow[];
  readonly summary: { readonly total: number; readonly importable: number; readonly invalid: number; readonly conflicts: number };
}

interface PreviewInput {
  readonly userId: string;
  readonly accountId: string;
  readonly batchId: string;
  readonly provider: "MANUAL";
  readonly idempotencyKey: string;
  readonly text: string;
  readonly mapping: ImportMapping;
  readonly existingKeys?: readonly string[];
}

export function createImportPreview(input: PreviewInput): ImportPreview {
  if (!input.userId || !input.idempotencyKey || !input.batchId) throw new RangeError("Import preview requires authenticated identifiers and idempotency key");
  const parsed = parseImportCsv({ text: input.text, accountId: input.accountId, provider: input.provider, currency: "LKR", mapping: input.mapping });
  const existing = new Set(input.existingKeys ?? []);
  const seen = new Set<string>();
  const rows = parsed.rows.map((row) => {
    const primaryKey = row.providerTransactionId ? providerKey(input.provider, input.accountId, row.providerTransactionId) : undefined;
    const fallbackKey = fingerprint(input.accountId, row);
    const dedupeKey = primaryKey ?? fallbackKey;
    const conflict = existing.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);
    return Object.freeze({ ...row, id: stableUuid(`import-row:${input.batchId}:${row.rowNumber}`), state: conflict ? "CONFLICT" as const : "PARSED" as const, ...(primaryKey ? { primaryKey } : {}), fallbackKey, dedupeKey });
  });
  const conflicts = rows.filter((row) => row.state === "CONFLICT").length;
  return Object.freeze({ batchId: input.batchId, accountId: input.accountId, rows: Object.freeze(rows), summary: Object.freeze({ total: rows.length, importable: rows.length - conflicts, invalid: 0, conflicts }) });
}

const uuid = z.uuid();
const idempotencyKey = z.string().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9:_-]*$/);
const version = z.number().int().nonnegative();
const money = z.string().regex(/^-?(?:0|[1-9]\d*)\.\d{2}$/);
const trustedAccount = z.strictObject({ id: uuid, userId: uuid });
const commitInput = z.strictObject({
  userId: uuid,
  batch: z.strictObject({ id: uuid, userId: uuid, state: z.literal("REVIEWING"), version }),
  preview: z.object({ batchId: uuid, accountId: uuid, rows: z.array(z.object({ id: uuid, state: z.enum(["PARSED", "CONFLICT", "USER_LOCKED"]), amount: money, effectiveDate: z.iso.date() }).passthrough()) }).passthrough(),
  selectedRowIds: z.array(uuid).min(1),
  expectedVersion: version,
  idempotencyKey,
  occurredAt: z.iso.datetime({ offset: true }),
  accounts: z.strictObject({ target: trustedAccount, counter: trustedAccount }),
});

const importRowClaimInput = z.strictObject({
  id: uuid,
  userId: uuid,
  importBatchId: uuid,
  accountId: uuid,
  idempotencyKey,
  dedupeKey: z.string().min(1).max(512),
  fingerprint: z.string().min(1).max(128),
  amount: z.string().regex(/^-?(?:0|[1-9]\d*)\.\d{2}$/).refine((value) => value !== "0.00" && value !== "-0.00"),
  effectiveDate: z.iso.date(),
  raw: z.record(z.string(), z.string()),
  primaryKey: z.string().min(1).max(512).optional(),
  providerTransactionId: z.string().min(1).max(512).optional(),
  merchant: z.string().max(500).optional(),
  description: z.string().max(2_000).optional(),
});

/**
 * Atomically claims a provider/account dedupe namespace. PostgreSQL's
 * `ON CONFLICT DO NOTHING` lets the same transaction persist a reviewable
 * conflict row after a uniqueness contention instead of losing the source row.
 */
export async function persistImportRowWithDedupeClaim(prisma: PrismaClient, input: unknown): Promise<{ readonly id: string; readonly state: "PARSED" | "CONFLICT" | "PENDING_RECONCILIATION" | "IMPORTED" }> {
  const row = importRowClaimInput.parse(input);
  return prisma.$transaction((transaction) => persistImportRowClaim(transaction, row));
}

/** Runs the same claim-or-conflict protocol inside a caller-owned atomic workflow. */
export async function persistImportRowWithDedupeClaimInTransaction(transaction: Prisma.TransactionClient, input: unknown): Promise<{ readonly id: string; readonly state: "PARSED" | "CONFLICT" | "PENDING_RECONCILIATION" | "IMPORTED" }> {
  return persistImportRowClaim(transaction, importRowClaimInput.parse(input));
}

async function persistImportRowClaim(transaction: Prisma.TransactionClient, row: z.output<typeof importRowClaimInput>): Promise<{ readonly id: string; readonly state: "PARSED" | "CONFLICT" | "PENDING_RECONCILIATION" | "IMPORTED" }> {
    const [batch, account] = await Promise.all([
      transaction.importBatch.findFirst({ where: { id: row.importBatchId, userId: row.userId }, select: { id: true, userId: true, provider: true } }),
      transaction.financialAccount.findFirst({ where: { id: row.accountId, userId: row.userId }, select: { id: true, userId: true } }),
    ]);
    if (!batch || !account) throw new RangeError("Import row batch or account is outside the authenticated owner scope");

    const existing = await transaction.importRow.findUnique({
      where: { id: row.id },
      select: { id: true, importBatchId: true, accountId: true, provider: true, state: true, dedupeKey: true, dedupeClaimKey: true, idempotencyKey: true, fingerprint: true, amount: true, effectiveDate: true, raw: true, primaryKey: true, providerTransactionId: true, merchant: true, description: true, importBatch: { select: { userId: true } } },
    });
    if (existing) return existingImportRowResult(existing, row, batch.provider);

    const claimed = await transaction.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "ImportRow" ("id", "importBatchId", "accountId", "provider", "state", "version", "dedupeKey", "dedupeClaimKey", "idempotencyKey", "primaryKey", "providerTransactionId", "fingerprint", "merchant", "description", "amount", "effectiveDate", "raw", "createdAt")
      VALUES (${row.id}::uuid, ${row.importBatchId}::uuid, ${row.accountId}::uuid, ${batch.provider}::"SyncProvider", 'PARSED'::"ImportRowState", 0, ${row.dedupeKey}, ${row.dedupeKey}, ${row.idempotencyKey}, ${row.primaryKey ?? null}, ${row.providerTransactionId ?? null}, ${row.fingerprint}, ${row.merchant ?? null}, ${row.description ?? null}, ${row.amount}::numeric, ${row.effectiveDate}::date, ${JSON.stringify(row.raw)}::jsonb, NOW())
      ON CONFLICT DO NOTHING
      RETURNING "id"
    `;
    if (claimed.length === 1) return Object.freeze({ id: row.id, state: "PARSED" as const });

    const concurrentRetry = await transaction.importRow.findUnique({
      where: { id: row.id },
      select: { id: true, importBatchId: true, accountId: true, provider: true, state: true, dedupeKey: true, dedupeClaimKey: true, idempotencyKey: true, fingerprint: true, amount: true, effectiveDate: true, raw: true, primaryKey: true, providerTransactionId: true, merchant: true, description: true, importBatch: { select: { userId: true } } },
    });
    if (concurrentRetry) return existingImportRowResult(concurrentRetry, row, batch.provider);

    const conflict = await transaction.importRow.create({
      data: {
        id: row.id,
        importBatchId: row.importBatchId,
        accountId: row.accountId,
        provider: batch.provider,
        state: "CONFLICT",
        dedupeKey: row.dedupeKey,
        dedupeClaimKey: null,
        idempotencyKey: row.idempotencyKey,
        primaryKey: row.primaryKey,
        providerTransactionId: row.providerTransactionId,
        fingerprint: row.fingerprint,
        merchant: row.merchant,
        description: row.description,
        amount: row.amount,
        effectiveDate: new Date(`${row.effectiveDate}T00:00:00.000Z`),
        raw: row.raw,
      },
    });
    return Object.freeze({ id: conflict.id, state: "CONFLICT" as const });
}

function existingImportRowResult(
  existing: { readonly id: string; readonly importBatchId: string; readonly accountId: string | null; readonly provider: "MANUAL"; readonly state: "PARSED" | "PENDING_RECONCILIATION" | "CONFLICT" | "USER_LOCKED" | "IMPORTED" | "SKIPPED"; readonly dedupeKey: string; readonly dedupeClaimKey: string | null; readonly idempotencyKey: string; readonly fingerprint: string; readonly amount: { toFixed(decimalPlaces: number): string }; readonly effectiveDate: Date; readonly raw: unknown; readonly primaryKey: string | null; readonly providerTransactionId: string | null; readonly merchant: string | null; readonly description: string | null; readonly importBatch: { readonly userId: string } }, row: z.output<typeof importRowClaimInput>, provider: "MANUAL"): { readonly id: string; readonly state: "PARSED" | "CONFLICT" | "PENDING_RECONCILIATION" | "IMPORTED" } {
  if (existing.importBatch.userId !== row.userId || existing.importBatchId !== row.importBatchId || existing.accountId !== row.accountId) throw new RangeError("Import row ID is outside the authenticated owner scope");
  const matches = existing.provider === provider
    && existing.dedupeKey === row.dedupeKey
    && (existing.dedupeClaimKey === null || existing.dedupeClaimKey === row.dedupeKey)
    && existing.idempotencyKey === row.idempotencyKey
    && existing.fingerprint === row.fingerprint
    && existing.amount.toFixed(2) === row.amount
    && existing.effectiveDate.toISOString().slice(0, 10) === row.effectiveDate
    && stableRaw(existing.raw) === stableRaw(row.raw)
    && existing.primaryKey === (row.primaryKey ?? null)
    && existing.providerTransactionId === (row.providerTransactionId ?? null)
    && existing.merchant === (row.merchant ?? null)
    && existing.description === (row.description ?? null);
  if (!matches) throw new RangeError("Import row idempotent retry payload mismatch");
  if (existing.state === "USER_LOCKED" || existing.state === "SKIPPED") throw new RangeError("Import row retry is not importable");
  return Object.freeze({ id: existing.id, state: existing.state });
}

function stableRaw(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return JSON.stringify(raw);
  return JSON.stringify(Object.entries(raw).sort(([left], [right]) => left.localeCompare(right)));
}

export function createImportCommitCommand(input: unknown) {
  const command = commitInput.parse(input);
  if (command.userId !== command.batch.userId || command.userId !== command.accounts.target.userId || command.userId !== command.accounts.counter.userId) throw new RangeError("Import commit owner mismatch");
  if (command.accounts.target.id !== command.preview.accountId || command.accounts.target.id === command.accounts.counter.id) throw new RangeError("Import commit requires trusted distinct account context");
  if (command.preview.batchId !== command.batch.id) throw new RangeError("Import commit has invalid batch");
  if (command.batch.version !== command.expectedVersion) throw new RangeError("Import batch commit is stale");
  const selected = command.selectedRowIds.map((id) => command.preview.rows.find((row) => row.id === id));
  if (selected.some((row) => !row || (row.state !== "PARSED" && row.state !== "USER_LOCKED"))) throw new RangeError("Only importable or resolved import rows can be committed");
  if (new Set(command.selectedRowIds).size !== command.selectedRowIds.length) throw new RangeError("Import rows must be selected once");
  const rows = selected as unknown as (ImportPreviewRow & { readonly state: "PARSED" | "USER_LOCKED" })[];
  const effectiveLocalDate = rows.map((row) => row.effectiveDate).sort().at(-1) ?? "1970-01-01";
  return Object.freeze({
    input: command,
    atomic: true,
    batch: { aggregate: "import_batch" as const, id: command.batch.id, userId: command.userId, expectedState: "REVIEWING" as const, expectedVersion: command.expectedVersion, nextState: "COMMITTED" as const, nextVersion: command.expectedVersion + 1 },
    rows: rows.filter((row) => row.state === "PARSED").map((row) => ({ aggregate: "import_row" as const, id: row.id, userId: command.userId, expectedState: "PARSED" as const, expectedVersion: 0, nextState: "IMPORTED" as const, nextVersion: 1 })),
    transactions: rows.filter((row) => row.state === "PARSED").map((row) => transactionDescriptor(command.userId, command.idempotencyKey, row, command.accounts.target.id, command.accounts.counter.id)),
    audit: { userId: command.userId, entityType: "ImportBatch", entityId: command.batch.id, action: "import.batch_committed", data: { rowCount: rows.length, expectedVersion: command.expectedVersion, nextVersion: command.expectedVersion + 1, occurredAt: command.occurredAt } },
    outbox: { userId: command.userId, type: "import.batch_committed", aggregateType: "ImportBatch", aggregateId: command.batch.id, expectedState: "REVIEWING", idempotencyKey: command.idempotencyKey, effectiveLocalDate, payload: { rowIds: rows.map((row) => row.id), occurredAt: command.occurredAt }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}

function transactionDescriptor(userId: string, importIdempotencyKey: string, row: ImportPreviewRow, targetAccountId: string, counterAccountId: string) {
  const expense = row.amount.startsWith("-");
  const amount = expense ? row.amount.slice(1) : row.amount;
  const transactionId = stableUuid(`import-transaction:${row.id}`);
  const debitAccountId = expense ? counterAccountId : targetAccountId;
  const creditAccountId = expense ? targetAccountId : counterAccountId;
  const metadata = {
    ...(row.merchant === undefined ? {} : { merchant: row.merchant }),
    ...(row.description === undefined ? {} : { notes: row.description }),
  };
  return createTransactionWriteCommand({
    userId,
    idempotencyKey: `import:${createHash("sha256").update(`${importIdempotencyKey}:${row.id}`, "utf8").digest("hex")}`,
    transaction: { id: transactionId, kind: expense ? "EXPENSE" : "INCOME", state: "POSTED", amount, currency: "LKR", effectiveDate: row.effectiveDate, expectedVersion: 0 },
    postings: [
      { id: stableUuid(`import-posting-debit:${row.id}`), accountId: debitAccountId, amount, direction: "DEBIT", status: "CLEARED", expectedVersion: 0, ...metadata },
      { id: stableUuid(`import-posting-credit:${row.id}`), accountId: creditAccountId, amount, direction: "CREDIT", status: "CLEARED", expectedVersion: 0, ...metadata },
    ],
  });
}

function providerKey(provider: string, accountId: string, providerTransactionId: string): string {
  return `${provider.toLocaleLowerCase("en-LK")}:${accountId}:${normalize(providerTransactionId)}`;
}

function fingerprint(accountId: string, row: ParsedImportRow): string {
  return createHash("sha256").update([accountId, row.effectiveDate, row.amount, normalize(row.merchant ?? ""), normalize(row.description ?? "")].join("\u001f"), "utf8").digest("hex");
}

function normalize(value: string): string {
  return value.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en-LK").trim().replace(/\s+/g, " ");
}

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
