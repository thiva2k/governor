import { createHash } from "node:crypto";
import { z } from "zod";

import { createTransactionWriteCommand } from "../transactions/transaction-service";
import { PrismaClient } from "../../../generated/prisma/client";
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
  preview: z.object({ batchId: uuid, accountId: uuid, rows: z.array(z.object({ id: uuid, state: z.enum(["PARSED", "CONFLICT"]), amount: money, effectiveDate: z.iso.date() }).passthrough()) }).passthrough(),
  selectedRowIds: z.array(uuid).min(1),
  idempotencyKey,
  occurredAt: z.iso.datetime({ offset: true }),
  accounts: z.strictObject({ target: trustedAccount, counter: trustedAccount }),
});

const importRowClaimInput = z.strictObject({
  id: uuid,
  importBatchId: uuid,
  accountId: uuid,
  provider: z.literal("MANUAL"),
  dedupeKey: z.string().min(1).max(512),
  fingerprint: z.string().min(1).max(128),
  amount: z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/).refine((value) => value !== "0.00"),
  effectiveDate: z.iso.date(),
  raw: z.record(z.string(), z.string()),
});

/**
 * Atomically claims a provider/account dedupe namespace. PostgreSQL's
 * `ON CONFLICT DO NOTHING` lets the same transaction persist a reviewable
 * conflict row after a uniqueness contention instead of losing the source row.
 */
export async function persistImportRowWithDedupeClaim(prisma: PrismaClient, input: unknown): Promise<{ readonly id: string; readonly state: "PARSED" | "CONFLICT" }> {
  const row = importRowClaimInput.parse(input);
  return prisma.$transaction(async (transaction) => {
    const claimed = await transaction.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "ImportRow" ("id", "importBatchId", "accountId", "provider", "state", "version", "dedupeKey", "dedupeClaimKey", "fingerprint", "amount", "effectiveDate", "raw", "createdAt")
      VALUES (${row.id}::uuid, ${row.importBatchId}::uuid, ${row.accountId}::uuid, ${row.provider}::"SyncProvider", 'PARSED'::"ImportRowState", 0, ${row.dedupeKey}, ${row.dedupeKey}, ${row.fingerprint}, ${row.amount}::numeric, ${row.effectiveDate}::date, ${JSON.stringify(row.raw)}::jsonb, NOW())
      ON CONFLICT DO NOTHING
      RETURNING "id"
    `;
    if (claimed.length === 1) return Object.freeze({ id: row.id, state: "PARSED" as const });

    const conflict = await transaction.importRow.create({
      data: {
        id: row.id,
        importBatchId: row.importBatchId,
        accountId: row.accountId,
        provider: row.provider,
        state: "CONFLICT",
        dedupeKey: row.dedupeKey,
        dedupeClaimKey: null,
        fingerprint: row.fingerprint,
        amount: row.amount,
        effectiveDate: new Date(`${row.effectiveDate}T00:00:00.000Z`),
        raw: row.raw,
      },
    });
    return Object.freeze({ id: conflict.id, state: "CONFLICT" as const });
  });
}

export function createImportCommitCommand(input: unknown) {
  const command = commitInput.parse(input);
  if (command.userId !== command.batch.userId || command.userId !== command.accounts.target.userId || command.userId !== command.accounts.counter.userId) throw new RangeError("Import commit owner mismatch");
  if (command.accounts.target.id !== command.preview.accountId || command.accounts.target.id === command.accounts.counter.id) throw new RangeError("Import commit requires trusted distinct account context");
  if (command.preview.batchId !== command.batch.id) throw new RangeError("Import commit has invalid batch");
  const selected = command.selectedRowIds.map((id) => command.preview.rows.find((row) => row.id === id));
  if (selected.some((row) => !row || row.state !== "PARSED")) throw new RangeError("Only importable rows can be committed");
  if (new Set(command.selectedRowIds).size !== command.selectedRowIds.length) throw new RangeError("Import rows must be selected once");
  const rows = selected as unknown as ImportPreviewRow[];
  const effectiveLocalDate = rows.map((row) => row.effectiveDate).sort().at(-1) ?? "1970-01-01";
  return Object.freeze({
    input: command,
    atomic: true,
    batch: { aggregate: "import_batch" as const, id: command.batch.id, userId: command.userId, expectedState: "REVIEWING" as const, expectedVersion: command.batch.version, nextState: "COMMITTED" as const, nextVersion: command.batch.version + 1 },
    rows: rows.map((row) => ({ aggregate: "import_row" as const, id: row.id, userId: command.userId, expectedState: "PARSED" as const, expectedVersion: 0, nextState: "IMPORTED" as const, nextVersion: 1 })),
    transactions: rows.map((row) => transactionDescriptor(command.userId, command.idempotencyKey, row, command.accounts.target.id, command.accounts.counter.id)),
    audit: { userId: command.userId, entityType: "ImportBatch", entityId: command.batch.id, action: "import.batch_committed", data: { rowCount: rows.length, expectedVersion: command.batch.version, nextVersion: command.batch.version + 1, occurredAt: command.occurredAt } },
    outbox: { userId: command.userId, type: "import.batch_committed", aggregateType: "ImportBatch", aggregateId: command.batch.id, expectedState: "REVIEWING", idempotencyKey: command.idempotencyKey, effectiveLocalDate, payload: { rowIds: rows.map((row) => row.id), occurredAt: command.occurredAt }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}

function transactionDescriptor(userId: string, importIdempotencyKey: string, row: ImportPreviewRow, targetAccountId: string, counterAccountId: string) {
  const amount = row.amount.startsWith("-") ? row.amount.slice(1) : row.amount;
  const transactionId = stableUuid(`import-transaction:${row.id}`);
  const debitAccountId = row.amount.startsWith("-") ? targetAccountId : counterAccountId;
  const creditAccountId = row.amount.startsWith("-") ? counterAccountId : targetAccountId;
  return createTransactionWriteCommand({
    userId,
    idempotencyKey: `import:${createHash("sha256").update(`${importIdempotencyKey}:${row.id}`, "utf8").digest("hex")}`,
    transaction: { id: transactionId, kind: "EXPENSE", state: "POSTED", amount, currency: "LKR", effectiveDate: row.effectiveDate, expectedVersion: 0 },
    postings: [
      { id: stableUuid(`import-posting-debit:${row.id}`), accountId: debitAccountId, amount, direction: "DEBIT", status: "CLEARED", expectedVersion: 0 },
      { id: stableUuid(`import-posting-credit:${row.id}`), accountId: creditAccountId, amount, direction: "CREDIT", status: "CLEARED", expectedVersion: 0 },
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
