import { createHash } from "node:crypto";

import { parseImportCsv, type ParsedImportRow } from "./import-parser";
import type { ImportMapping } from "./import-mapper";

export interface ImportPreviewRow extends ParsedImportRow {
  readonly id: string;
  readonly state: "PARSED" | "CONFLICT";
  readonly primaryKey?: string;
  readonly fallbackKey: string;
}

export interface ImportPreview {
  readonly batchId: string;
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
    return Object.freeze({ ...row, id: stableUuid(`import-row:${input.batchId}:${row.rowNumber}`), state: conflict ? "CONFLICT" as const : "PARSED" as const, ...(primaryKey ? { primaryKey } : {}), fallbackKey });
  });
  const conflicts = rows.filter((row) => row.state === "CONFLICT").length;
  return Object.freeze({ batchId: input.batchId, rows: Object.freeze(rows), summary: Object.freeze({ total: rows.length, importable: rows.length - conflicts, invalid: 0, conflicts }) });
}

export function createImportCommitCommand(input: { readonly userId: string; readonly batch: { readonly id: string; readonly userId: string; readonly state: "REVIEWING"; readonly version: number }; readonly preview: ImportPreview; readonly selectedRowIds: readonly string[]; readonly idempotencyKey: string }) {
  if (!input.userId || input.userId !== input.batch.userId) throw new RangeError("Import commit owner mismatch");
  if (!input.idempotencyKey || input.preview.batchId !== input.batch.id) throw new RangeError("Import commit has invalid batch or idempotency key");
  const selected = input.selectedRowIds.map((id) => input.preview.rows.find((row) => row.id === id));
  if (selected.some((row) => !row || row.state !== "PARSED")) throw new RangeError("Only importable rows can be committed");
  if (new Set(input.selectedRowIds).size !== input.selectedRowIds.length) throw new RangeError("Import rows must be selected once");
  const rows = selected as ImportPreviewRow[];
  const effectiveLocalDate = rows.map((row) => row.effectiveDate).sort().at(-1) ?? "1970-01-01";
  return Object.freeze({
    input,
    atomic: true,
    batch: { aggregate: "import_batch" as const, id: input.batch.id, userId: input.userId, expectedState: "REVIEWING" as const, expectedVersion: input.batch.version, nextState: "COMMITTED" as const, nextVersion: input.batch.version + 1 },
    rows: rows.map((row) => ({ aggregate: "import_row" as const, id: row.id, userId: input.userId, expectedState: "PARSED" as const, expectedVersion: 0, nextState: "IMPORTED" as const, nextVersion: 1 })),
    transactions: rows.map((row) => transactionDescriptor(input.userId, row)),
    audit: { userId: input.userId, entityType: "ImportBatch", entityId: input.batch.id, action: "import.batch_committed", data: { rowCount: rows.length, expectedVersion: input.batch.version, nextVersion: input.batch.version + 1 } },
    outbox: { userId: input.userId, type: "import.batch_committed", aggregateType: "ImportBatch", aggregateId: input.batch.id, expectedState: "REVIEWING", idempotencyKey: input.idempotencyKey, effectiveLocalDate, payload: { rowIds: rows.map((row) => row.id) }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: input.idempotencyKey } },
  });
}

function transactionDescriptor(userId: string, row: ImportPreviewRow) {
  const amount = row.amount.startsWith("-") ? row.amount.slice(1) : row.amount;
  const transactionId = stableUuid(`import-transaction:${row.id}`);
  const debitAccountId = row.amount.startsWith("-") ? stableUuid(`import-counterparty:${row.id}`) : stableUuid(`import-cash:${row.id}`);
  const creditAccountId = row.amount.startsWith("-") ? stableUuid(`import-cash:${row.id}`) : stableUuid(`import-counterparty:${row.id}`);
  return Object.freeze({
    id: transactionId, userId, kind: "EXPENSE" as const, state: "POSTED" as const, amount, currency: "LKR", effectiveDate: row.effectiveDate, source: "IMPORT" as const,
    postings: Object.freeze([
      { id: stableUuid(`import-posting-debit:${row.id}`), accountId: debitAccountId, amount, direction: "DEBIT" as const, status: "CLEARED" as const },
      { id: stableUuid(`import-posting-credit:${row.id}`), accountId: creditAccountId, amount, direction: "CREDIT" as const, status: "CLEARED" as const },
    ]),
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
