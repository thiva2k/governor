"use server";

import { createHash } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  createPolicyFailure,
  isSessionOwner,
  type PolicyFailure,
  type SessionOwner,
  PolicyError,
} from "../../../lib/policy/owner-policy";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { createTransactionRepo, type TransactionMinimalDto } from "../../../lib/dal/transaction-repo";
import type { TransactionState } from "../../../generated/prisma/client";
import { createManualTransactionWriter, type ManualTransactionWriter } from "../../../lib/transactions/transaction-write-service";

interface TransactionListInput {
  state?: TransactionState;
  take?: number;
}

interface TransactionReadInput {
  id: string;
}

interface TransactionActionsDeps {
  repo?: ReturnType<typeof createTransactionRepo>;
  authOwner?: () => Promise<unknown>;
}

interface ManualTransactionActionDeps {
  readonly authOwner?: () => Promise<unknown>;
  readonly transactions?: ManualTransactionWriter;
}

interface ImportActionDeps {
  readonly authOwner?: () => Promise<unknown>;
  readonly imports?: { preview(input: { readonly userId: string; readonly accountId: string; readonly idempotencyKey: string; readonly csv: string; readonly mapping: { readonly dateColumn: string; readonly amountColumn: string; readonly merchantColumn?: string; readonly descriptionColumn?: string; readonly providerTransactionIdColumn?: string } }): Promise<{ readonly batchId: string }> };
}

function throwPolicy(failure: unknown): never {
  throw new PolicyError(failure as PolicyFailure);
}

async function resolveSessionOwner(authOwner?: () => Promise<unknown>): Promise<SessionOwner> {
  if (authOwner == null) {
    return authorizeSessionOwner({
      throwPolicyFailure: throwPolicy,
    });
  }

  const rawOwner = await authOwner();
  if (rawOwner == null) {
    throwPolicy(createPolicyFailure(401, "UNAUTHENTICATED", "missing session"));
  }
  if (typeof rawOwner === "string") {
    if (!isSessionOwner(rawOwner)) {
      throwPolicy(createPolicyFailure(422, "INVALID_INPUT", "malformed session owner"));
    }
    return rawOwner;
  }

  return authorizeSessionOwner({
    getServerSession: async () => rawOwner,
    throwPolicyFailure: throwPolicy,
  });
}

const manualTransactionSchema = z.object({
  kind: z.enum(["EXPENSE", "INCOME", "TRANSFER"]), amount: z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/), effectiveDate: z.iso.date(), accountId: z.string().uuid(), counterAccountId: z.string().uuid().optional(), categoryId: z.string().uuid().optional(), merchant: z.string().trim().min(1).max(200).optional(), notes: z.string().trim().max(500).optional(), idempotencyKey: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/),
}).strict();

function manualForm(formData: FormData) {
  return manualTransactionSchema.safeParse({ kind: formData.get("kind"), amount: formData.get("amount"), effectiveDate: formData.get("effectiveDate"), accountId: formData.get("accountId"), counterAccountId: formData.get("counterAccountId") || undefined, categoryId: formData.get("categoryId") || undefined, merchant: formData.get("merchant") || undefined, notes: formData.get("notes") || undefined, idempotencyKey: formData.get("idempotencyKey") });
}

export async function createManualTransactionAction(formData: FormData, deps: ManualTransactionActionDeps = {}): Promise<{ readonly id: string; readonly duplicate: boolean }> {
  const userId = await resolveSessionOwner(deps.authOwner);
  const parsed = manualForm(formData);
  if (!parsed.success || (parsed.data.kind === "TRANSFER" && parsed.data.counterAccountId === undefined)) throwPolicy(createPolicyFailure(422, "INVALID_INPUT", "invalid transaction input"));
  try {
    const result = await (deps.transactions ?? createManualTransactionWriter()).create({ userId, ...parsed.data });
    revalidatePath("/transactions"); revalidatePath("/dashboard"); revalidatePath("/budgets");
    return result;
  } catch (error) {
    if (error instanceof RangeError) throwPolicy(createPolicyFailure(409, "VERSION_MISMATCH", "transaction context changed before this write"));
    throw error;
  }
}

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function previewCsvImportAction(formData: FormData, deps: ImportActionDeps = {}): Promise<{ readonly batchId: string }> {
  const userId = await resolveSessionOwner(deps.authOwner);
  const source = formData.get("file") ?? formData.get("csv");
  const csv = typeof source === "string" ? source : source instanceof File && source.size <= 1_000_000 ? await source.text() : "";
  const parsed = z.object({ accountId: z.string().uuid(), idempotencyKey: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/), csv: z.string().min(1).max(1_000_000), dateColumn: z.string().trim().min(1).max(100), amountColumn: z.string().trim().min(1).max(100), merchantColumn: z.string().trim().max(100).optional(), descriptionColumn: z.string().trim().max(100).optional(), providerTransactionIdColumn: z.string().trim().max(100).optional() }).safeParse({ accountId: formData.get("accountId"), idempotencyKey: formData.get("idempotencyKey"), csv, dateColumn: formData.get("dateColumn"), amountColumn: formData.get("amountColumn"), merchantColumn: formData.get("merchantColumn") || undefined, descriptionColumn: formData.get("descriptionColumn") || undefined, providerTransactionIdColumn: formData.get("providerTransactionIdColumn") || undefined });
  if (!parsed.success) throwPolicy(createPolicyFailure(422, "INVALID_INPUT", "invalid CSV import input"));
  if (deps.imports !== undefined) return deps.imports.preview({ userId, ...parsed.data, mapping: { dateColumn: parsed.data.dateColumn, amountColumn: parsed.data.amountColumn, merchantColumn: parsed.data.merchantColumn, descriptionColumn: parsed.data.descriptionColumn, providerTransactionIdColumn: parsed.data.providerTransactionIdColumn } });
  // The persisted workflow is loaded lazily so authorization and form validation happen first.
  const { createImportWorkflow } = await import("../../../lib/import/import-workflow");
  const result = await createImportWorkflow().preview({ userId, ...parsed.data, mapping: { dateColumn: parsed.data.dateColumn, amountColumn: parsed.data.amountColumn, merchantColumn: parsed.data.merchantColumn, descriptionColumn: parsed.data.descriptionColumn, providerTransactionIdColumn: parsed.data.providerTransactionIdColumn } });
  revalidatePath("/transactions");
  return { batchId: result.batchId || stableUuid(`import:${userId}:${parsed.data.idempotencyKey}`) };
}

export async function decideCsvImportConflictAction(formData: FormData): Promise<void> {
  const userId = await resolveSessionOwner();
  const parsed = z.object({ batchId: z.string().uuid(), rowId: z.string().uuid(), expectedVersion: z.coerce.number().int().nonnegative(), decision: z.enum(["skip", "replace", "keep_existing", "merge_metadata"]), idempotencyKey: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) throwPolicy(createPolicyFailure(422, "INVALID_INPUT", "invalid import conflict decision"));
  try { await (await import("../../../lib/import/import-workflow")).createImportWorkflow().decideConflict({ userId, ...parsed.data }); }
  catch (error) { if (error instanceof RangeError) throwPolicy(createPolicyFailure(409, "VERSION_MISMATCH", "import conflict changed before this decision")); throw error; }
  revalidatePath("/transactions");
}

export async function commitCsvImportAction(formData: FormData): Promise<void> {
  const userId = await resolveSessionOwner();
  const parsed = z.object({ batchId: z.string().uuid(), expectedVersion: z.coerce.number().int().nonnegative(), idempotencyKey: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/) }).safeParse({ batchId: formData.get("batchId"), expectedVersion: formData.get("expectedVersion"), idempotencyKey: formData.get("idempotencyKey") });
  const rowIds = formData.getAll("rowId").map((value) => typeof value === "string" ? value : "");
  if (!parsed.success || rowIds.length === 0 || rowIds.some((id) => !z.uuid().safeParse(id).success)) throwPolicy(createPolicyFailure(422, "INVALID_INPUT", "invalid import commit"));
  try { await (await import("../../../lib/import/import-workflow")).createImportWorkflow().commit({ userId, ...parsed.data, rowIds }); }
  catch (error) { if (error instanceof RangeError) throwPolicy(createPolicyFailure(409, "VERSION_MISMATCH", "import changed before this commit")); throw error; }
  revalidatePath("/transactions"); revalidatePath("/dashboard"); revalidatePath("/budgets");
}

export async function listTransactionsAction(
  input: TransactionListInput = {},
  deps: TransactionActionsDeps = {},
): Promise<TransactionMinimalDto[]> {
  const repo = deps.repo ?? createTransactionRepo();
  const ownerId = await resolveSessionOwner(deps.authOwner);
  return repo.findMany({
    userId: ownerId,
    state: input.state,
    take: input.take,
  });
}

export async function readTransactionAction(
  input: TransactionReadInput,
  deps: TransactionActionsDeps = {},
): Promise<TransactionMinimalDto | null> {
  const repo = deps.repo ?? createTransactionRepo();
  const ownerId = await resolveSessionOwner(deps.authOwner);
  const transaction = await repo.findFirst({
    id: input.id,
    userId: ownerId,
  });
  if (transaction === null) {
    throwPolicy(createPolicyFailure(403, "FORBIDDEN", "forbidden", { resource: "transaction" }));
  }
  return transaction;
}
