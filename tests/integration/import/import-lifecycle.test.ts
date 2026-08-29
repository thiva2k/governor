import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";

vi.mock("server-only", () => ({}));

import { createImportPreview, createImportCommitCommand, persistImportRowWithDedupeClaim } from "../../../src/lib/app/import/import-service";
import { createImportMapping } from "../../../src/lib/app/import/import-mapper";
import { createImportWorkflow } from "../../../src/lib/import/import-workflow";
import { PrismaClient } from "../../../src/generated/prisma/client";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  account: "22222222-2222-4222-8222-222222222222",
  batch: "33333333-3333-4333-8333-333333333333",
  counterAccount: "44444444-4444-4444-8444-444444444444",
} as const;

const input = {
  userId: ids.owner,
  accountId: ids.account,
  batchId: ids.batch,
  provider: "MANUAL" as const,
  idempotencyKey: "import-2026-08-29-1",
  text: "Date,Amount,Merchant,Description,Reference\n2026-08-29,100.00,Market,groceries,ref-1\n2026-08-29,100.00,Market,groceries,ref-1\n2026-08-30,-20.00,Shop,refund,",
  mapping: createImportMapping({ dateColumn: "Date", amountColumn: "Amount", merchantColumn: "Merchant", descriptionColumn: "Description", providerTransactionIdColumn: "Reference" }),
};

describe("import service integration contract", () => {
  it("exposes an atomic claim-or-conflict persistence handoff", () => {
    expect(persistImportRowWithDedupeClaim).toBeTypeOf("function");
  });

  it("is deterministic across retries and distinguishes batch duplicates from persisted conflicts", () => {
    const first = createImportPreview(input);
    const retry = createImportPreview(input);
    const conflict = createImportPreview({ ...input, existingKeys: ["manual:22222222-2222-4222-8222-222222222222:ref-1"] });

    expect(retry).toEqual(first);
    expect(first.rows.map((row) => row.state)).toEqual(["PARSED", "CONFLICT", "PARSED"]);
    expect(conflict.rows.map((row) => row.state)).toEqual(["CONFLICT", "CONFLICT", "PARSED"]);
    expect(first.summary).toEqual({ total: 3, importable: 2, invalid: 0, conflicts: 1 });
    expect(first.rows[2]?.fallbackKey).toMatch(/^[a-f0-9]{64}$/);
  });

  it("generates an all-or-nothing, balanced-ledger commit plan and avoids duplicate events on retry", () => {
    const preview = createImportPreview(input);
    const command = createImportCommitCommand({
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING", version: 4 },
      preview,
      selectedRowIds: [preview.rows[0]!.id, preview.rows[2]!.id],
      expectedVersion: 4,
      idempotencyKey: input.idempotencyKey,
      occurredAt: "2026-08-29T10:00:00.000Z",
      accounts: { target: { id: ids.account, userId: ids.owner }, counter: { id: ids.counterAccount, userId: ids.owner } },
    });
    const retry = createImportCommitCommand({
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING", version: 4 },
      preview,
      selectedRowIds: [preview.rows[0]!.id, preview.rows[2]!.id],
      expectedVersion: 4,
      idempotencyKey: input.idempotencyKey,
      occurredAt: "2026-08-29T10:00:00.000Z",
      accounts: { target: { id: ids.account, userId: ids.owner }, counter: { id: ids.counterAccount, userId: ids.owner } },
    });

    expect(retry).toEqual(command);
    expect(command.atomic).toBe(true);
    expect(command.batch).toMatchObject({ expectedState: "REVIEWING", expectedVersion: 4, nextState: "COMMITTED", nextVersion: 5 });
    expect(command.transactions).toHaveLength(2);
    expect(command.transactions.every((transaction) => transaction.header.idempotencyKey && transaction.postings.length === 2 && transaction.postings[0]?.amount === transaction.postings[1]?.amount && transaction.postings.some((posting) => posting.accountId === ids.account) && transaction.postings.some((posting) => posting.accountId === ids.counterAccount))).toBe(true);
    expect(command.transactions.map((transaction) => ({ kind: transaction.header.operation === "CREATE" ? transaction.header.kind : null, spending: transaction.postings.find((posting) => posting.accountId === ids.account)?.direction, merchant: transaction.postings.find((posting) => posting.accountId === ids.account)?.merchant }))).toEqual([
      { kind: "INCOME", spending: "DEBIT", merchant: "Market" },
      { kind: "EXPENSE", spending: "CREDIT", merchant: "Shop" },
    ]);
    expect(command.outbox).toMatchObject({ idempotencyKey: input.idempotencyKey, effectiveLocalDate: "2026-08-30" });
    expect(() => createImportCommitCommand({ ...command.input, selectedRowIds: [preview.rows[1]!.id] })).toThrow("importable");
    expect(() => createImportCommitCommand({ ...command.input, accounts: { target: { id: ids.account, userId: ids.owner }, counter: { id: ids.counterAccount, userId: "22222222-2222-4222-8222-222222222222" } } })).toThrow("owner");
  });

  it("binds the commit CAS descriptor to the submitted expected version before any persistence work", () => {
    const preview = createImportPreview(input);
    const request = {
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING" as const, version: 4 },
      preview,
      selectedRowIds: [preview.rows[0]!.id],
      idempotencyKey: "import-version-bound",
      occurredAt: "2026-08-29T10:00:00.000Z",
      accounts: { target: { id: ids.account, userId: ids.owner }, counter: { id: ids.counterAccount, userId: ids.owner } },
    };

    expect(() => createImportCommitCommand({ ...request, expectedVersion: 3 })).toThrow("stale");
    expect(createImportCommitCommand({ ...request, expectedVersion: 4 }).batch).toMatchObject({ expectedVersion: 4, nextVersion: 5 });
  });
});

const databaseUrl = process.env.DATABASE_URL;
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("PostgreSQL import lifecycle persistence", () => {
  it("persists same-batch and cross-batch collisions as reviewable conflicts without a NULL bypass", async () => {
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
    const suffix = crypto.randomUUID();
    const user = await prisma.user.create({ data: { email: `task11-${suffix}@example.test` } });
    const account = await prisma.financialAccount.create({ data: { userId: user.id, name: "Task 11 account", accountType: "SPENDING" } });
    const otherUser = await prisma.user.create({ data: { email: `task11-other-${suffix}@example.test` } });
    const otherAccount = await prisma.financialAccount.create({ data: { userId: otherUser.id, name: "Other Task 11 account", accountType: "SPENDING" } });
    const batch = await prisma.importBatch.create({
      data: {
        userId: user.id,
        idempotencyKey: `task11-import-${suffix}`,
        uploadDigest: `sha256:${suffix}`,
        mapping: { dateColumn: "Date", amountColumn: "Amount" },
        effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z"),
      },
    });
    try {
      const row = { id: crypto.randomUUID(), userId: user.id, importBatchId: batch.id, accountId: account.id, idempotencyKey: `task11-row-${suffix}`, dedupeKey: "manual:dedupe-1", fingerprint: "same-fingerprint", amount: "1.00", effectiveDate: "2026-08-29", raw: {} };
      await expect(persistImportRowWithDedupeClaim(prisma, row)).resolves.toMatchObject({ state: "PARSED" });
      await expect(persistImportRowWithDedupeClaim(prisma, row)).resolves.toMatchObject({ id: row.id, state: "PARSED" });
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, fingerprint: "changed-fingerprint" })).rejects.toThrow("mismatch");
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), idempotencyKey: `task11-row-conflict-${suffix}`, fingerprint: "different-fingerprint" })).resolves.toMatchObject({ state: "CONFLICT" });
      const secondBatch = await prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: `task11-second-${suffix}`, uploadDigest: `sha256:second-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: secondBatch.id, idempotencyKey: `task11-row-second-${suffix}` })).resolves.toMatchObject({ state: "CONFLICT" });
      const [parallelOne, parallelTwo] = await Promise.all(["one", "two"].map((label) => prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: `task11-parallel-${label}-${suffix}`, uploadDigest: `sha256:parallel-${label}-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } })));
      const concurrent = await Promise.allSettled([
        persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: parallelOne.id, idempotencyKey: `parallel-one-${suffix}`, dedupeKey: "manual:parallel" }),
        persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: parallelTwo.id, idempotencyKey: `parallel-two-${suffix}`, dedupeKey: "manual:parallel" }),
      ]);
      expect(concurrent).toEqual(expect.arrayContaining([expect.objectContaining({ status: "fulfilled", value: expect.objectContaining({ state: "PARSED" }) }), expect.objectContaining({ status: "fulfilled", value: expect.objectContaining({ state: "CONFLICT" }) })]));
      const otherBatch = await prisma.importBatch.create({ data: { userId: otherUser.id, idempotencyKey: `task11-other-${suffix}`, uploadDigest: `sha256:other-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), userId: otherUser.id, importBatchId: otherBatch.id, accountId: otherAccount.id, idempotencyKey: `other-row-${suffix}` })).resolves.toMatchObject({ state: "PARSED" });
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: otherBatch.id, accountId: otherAccount.id, idempotencyKey: `cross-owner-${suffix}` })).rejects.toThrow("owner");
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), accountId: undefined })).rejects.toThrow();
      await expect(prisma.$executeRawUnsafe(`INSERT INTO "ImportRow" ("id", "importBatchId", "accountId", "provider", "state", "version", "dedupeKey", "fingerprint", "amount", "effectiveDate", "raw", "createdAt") VALUES ('${crypto.randomUUID()}', '${batch.id}', NULL, 'MANUAL', 'PARSED', 0, NULL, 'null-bypass', 1, DATE '2026-08-29', '{}'::jsonb, NOW())`)).rejects.toThrow();
      await expect(prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: batch.idempotencyKey, uploadDigest: `sha256:retry-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } })).rejects.toThrow();
    } finally {
      await prisma.importBatch.deleteMany({ where: { userId: user.id } });
      await prisma.importBatch.deleteMany({ where: { userId: otherUser.id } });
      await prisma.financialAccount.delete({ where: { id: account.id } });
      await prisma.financialAccount.delete({ where: { id: otherAccount.id } });
      await prisma.user.delete({ where: { id: otherUser.id } });
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  });
});

describeDatabase("Task 16 import workflow corrections", () => {
  it("persists both concurrent same-fingerprint previews and leaves one reviewable conflict", async () => {
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
    const suffix = crypto.randomUUID();
    const user = await prisma.user.create({ data: { email: `task16-preview-${suffix}@example.test` } });
    const account = await prisma.financialAccount.create({ data: { userId: user.id, name: "Task 16 preview account", accountType: "SPENDING" } });
    const workflow = createImportWorkflow(prisma);
    const request = {
      userId: user.id,
      accountId: account.id,
      csv: "Date,Amount,Merchant,Description\n2026-08-29,25.00,Market,groceries",
      mapping: { dateColumn: "Date", amountColumn: "Amount", merchantColumn: "Merchant", descriptionColumn: "Description" },
    };
    try {
      const previews = await Promise.all([
        workflow.preview({ ...request, idempotencyKey: `task16-preview-one-${suffix}` }),
        workflow.preview({ ...request, idempotencyKey: `task16-preview-two-${suffix}` }),
      ]);

      const rows = await prisma.importRow.findMany({
        where: { importBatchId: { in: previews.map((preview) => preview.batchId) } },
        select: { state: true, fingerprint: true },
      });
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.state).sort()).toEqual(["CONFLICT", "PARSED"]);
      expect(new Set(rows.map((row) => row.fingerprint))).toHaveLength(1);
    } finally {
      await prisma.auditLog.deleteMany({ where: { userId: user.id } });
      await prisma.outboxEvent.deleteMany({ where: { userId: user.id } });
      await prisma.transactionPosting.deleteMany({ where: { userId: user.id } });
      await prisma.transaction.deleteMany({ where: { userId: user.id } });
      await prisma.importRow.deleteMany({ where: { importBatch: { userId: user.id } } });
      await prisma.importBatch.deleteMany({ where: { userId: user.id } });
      await prisma.financialAccount.delete({ where: { id: account.id } });
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  });

  it("executes replace and metadata-merge conflict descriptors without duplicate effects on retry", async () => {
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
    const suffix = crypto.randomUUID();
    const user = await prisma.user.create({ data: { email: `task16-decisions-${suffix}@example.test` } });
    const account = await prisma.financialAccount.create({ data: { userId: user.id, name: "Task 16 import account", accountType: "SPENDING" } });
    const counter = await prisma.financialAccount.create({ data: { userId: user.id, name: "Task 16 clearing", accountType: "OTHER" } });
    const sourceId = crypto.randomUUID();
    const sourceDebit = crypto.randomUUID();
    const sourceCredit = crypto.randomUUID();
    const originalBatch = await prisma.importBatch.create({ data: { userId: user.id, state: "REVIEWING", version: 2, idempotencyKey: `task16-original-${suffix}`, uploadDigest: `sha256:${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
    const candidateBatch = await prisma.importBatch.create({ data: { userId: user.id, state: "REVIEWING", version: 2, idempotencyKey: `task16-candidate-${suffix}`, uploadDigest: `sha256:candidate-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
    const originalRowId = crypto.randomUUID();
    const replaceRowId = crypto.randomUUID();
    const mergeRowId = crypto.randomUUID();
    const workflow = createImportWorkflow(prisma);
    try {
      await prisma.transaction.create({ data: { id: sourceId, userId: user.id, kind: "EXPENSE", state: "POSTED", amount: "100.00", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), source: "IMPORT", notes: "Old description", idempotencyKey: `task16-source-${suffix}` } });
      await prisma.transactionPosting.createMany({ data: [
        { id: sourceDebit, userId: user.id, transactionId: sourceId, accountId: account.id, amount: "100.00", direction: "DEBIT", status: "CLEARED", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), source: "IMPORT", merchant: "Old merchant" },
        { id: sourceCredit, userId: user.id, transactionId: sourceId, accountId: counter.id, amount: "100.00", direction: "CREDIT", status: "CLEARED", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), source: "IMPORT" },
      ] });
      await prisma.importRow.create({ data: { id: originalRowId, importBatchId: originalBatch.id, accountId: account.id, state: "IMPORTED", dedupeKey: "task16:replace", dedupeClaimKey: "task16:replace", idempotencyKey: `task16-row-original-${suffix}`, fingerprint: "task16-replace-fingerprint", merchant: "Old merchant", description: "Old description", amount: "100.00", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), raw: {}, importedTransactionId: sourceId } });
      await prisma.importRow.createMany({ data: [
        { id: replaceRowId, importBatchId: candidateBatch.id, accountId: account.id, state: "CONFLICT", dedupeKey: "task16:replace", idempotencyKey: `task16-row-replace-${suffix}`, fingerprint: "task16-replace-fingerprint", merchant: "Replacement merchant", description: "Replacement description", amount: "80.00", effectiveDate: new Date("2026-08-30T00:00:00.000Z"), raw: {} },
        { id: mergeRowId, importBatchId: candidateBatch.id, accountId: account.id, state: "CONFLICT", dedupeKey: "task16:replace", idempotencyKey: `task16-row-merge-${suffix}`, fingerprint: "task16-replace-fingerprint", merchant: "Merged merchant", description: "Merged description", amount: "100.00", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), raw: {} },
      ] });

      const replace = { userId: user.id, batchId: candidateBatch.id, rowId: replaceRowId, expectedVersion: 0, decision: "replace" as const, idempotencyKey: `task16-replace-${suffix}` };
      await workflow.decideConflict(replace);
      await workflow.decideConflict(replace);

      const [source, replacement, resolvedReplace, reversalPostings] = await Promise.all([
        prisma.transaction.findUniqueOrThrow({ where: { id: sourceId }, select: { state: true, version: true } }),
        prisma.transaction.findMany({ where: { userId: user.id, source: "IMPORT", id: { not: sourceId } }, select: { id: true, amount: true, replacesTransactionId: true } }),
        prisma.importRow.findUniqueOrThrow({ where: { id: replaceRowId }, select: { state: true, userLocked: true, importedTransactionId: true } }),
        prisma.transactionPosting.findMany({ where: { transactionId: sourceId }, select: { reversed: true, version: true } }),
      ]);
      expect(source).toMatchObject({ state: "REVERSED", version: 1 });
      expect(reversalPostings).toEqual([expect.objectContaining({ reversed: true, version: 1 }), expect.objectContaining({ reversed: true, version: 1 })]);
      expect(replacement).toEqual(expect.arrayContaining([expect.objectContaining({ amount: expect.anything(), replacesTransactionId: sourceId })]));
      expect(resolvedReplace).toMatchObject({ state: "USER_LOCKED", userLocked: true });
      expect(resolvedReplace.importedTransactionId).not.toBeNull();

      const merge = { userId: user.id, batchId: candidateBatch.id, rowId: mergeRowId, expectedVersion: 0, decision: "merge_metadata" as const, idempotencyKey: `task16-merge-${suffix}` };
      await workflow.decideConflict(merge);
      const [mergedOriginal, resolvedMerge, transactionCount] = await Promise.all([
        prisma.importRow.findUniqueOrThrow({ where: { id: originalRowId }, select: { merchant: true, description: true, version: true } }),
        prisma.importRow.findUniqueOrThrow({ where: { id: mergeRowId }, select: { state: true, userLocked: true, importedTransactionId: true } }),
        prisma.transaction.count({ where: { userId: user.id } }),
      ]);
      expect(mergedOriginal).toMatchObject({ merchant: "Merged merchant", description: "Merged description", version: 1 });
      expect(resolvedMerge).toMatchObject({ state: "USER_LOCKED", userLocked: true, importedTransactionId: sourceId });
      expect(transactionCount).toBe(3);
      expect(await prisma.outboxEvent.count({ where: { userId: user.id } })).toBe(4);
      expect(await prisma.auditLog.count({ where: { userId: user.id } })).toBe(4);
    } finally {
      await prisma.auditLog.deleteMany({ where: { userId: user.id } });
      await prisma.outboxEvent.deleteMany({ where: { userId: user.id } });
      await prisma.transactionPosting.deleteMany({ where: { userId: user.id } });
      await prisma.transaction.deleteMany({ where: { userId: user.id } });
      await prisma.importRow.deleteMany({ where: { importBatch: { userId: user.id } } });
      await prisma.importBatch.deleteMany({ where: { userId: user.id } });
      await prisma.financialAccount.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  });
});

describeDatabase("Task 11 migration upgrade safety", () => {
  it("upgrades populated base rows without losing null-account previews or duplicate collisions", async () => {
    const sourceUrl = new URL(databaseUrl!);
    const databaseName = `task11_upgrade_${crypto.randomUUID().replaceAll("-", "")}`;
    const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
    await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
    await admin.$disconnect();
    sourceUrl.pathname = `/${databaseName}`;
    const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: sourceUrl.toString() }) });
    const baseMigration = fs.readFileSync(path.join(process.cwd(), "prisma/migrations/20260828_init_governor_mvp/migration.sql"), "utf8");
    const taskMigration = fs.readFileSync(path.join(process.cwd(), "prisma/migrations/20260829_add_import_lifecycle/migration.sql"), "utf8");
    const userId = "11111111-1111-4111-8111-111111111111";
    const accountId = "22222222-2222-4222-8222-222222222222";
    const batchOne = "33333333-3333-4333-8333-333333333333";
    const batchTwo = "44444444-4444-4444-8444-444444444444";
    try {
      await executeSqlScript(client, baseMigration);
      await executeSqlScript(client, `INSERT INTO "User" ("id", "email", "createdAt", "updatedAt") VALUES ('${userId}', 'upgrade@example.test', NOW(), NOW()); INSERT INTO "Account" ("id", "userId", "name", "accountType", "currentBalance", "currency", "syncProvider", "syncStatus", "createdAt", "updatedAt") VALUES ('${accountId}', '${userId}', 'upgrade account', 'SPENDING', 0, 'LKR', 'MANUAL', 'MANUAL', NOW(), NOW()); INSERT INTO "ImportBatch" ("id", "userId", "effectiveLocalDate", "createdAt", "updatedAt") VALUES ('${batchOne}', '${userId}', DATE '2026-08-29', NOW(), NOW()), ('${batchTwo}', '${userId}', DATE '2026-08-29', NOW(), NOW()); INSERT INTO "ImportRow" ("id", "importBatchId", "accountId", "state", "version", "fingerprint", "amount", "effectiveDate", "raw") VALUES ('55555555-5555-4555-8555-555555555555', '${batchOne}', '${accountId}', 'PARSED', 0, 'shared-fingerprint', 1, DATE '2026-08-29', '{}'::jsonb), ('66666666-6666-4666-8666-666666666666', '${batchTwo}', '${accountId}', 'PARSED', 0, 'shared-fingerprint', 1, DATE '2026-08-29', '{}'::jsonb), ('77777777-7777-4777-8777-777777777777', '${batchOne}', NULL, 'CONFLICT', 0, 'legacy-preview', 1, DATE '2026-08-29', '{}'::jsonb);`);
      await executeSqlScript(client, taskMigration);
      const rows = await client.$queryRawUnsafe<Array<{ id: string; state: string; accountId: string | null; dedupeKey: string; dedupeClaimKey: string | null }>>('SELECT "id", "state", "accountId", "dedupeKey", "dedupeClaimKey" FROM "ImportRow" ORDER BY "id"');
      expect(rows).toEqual([
        expect.objectContaining({ id: "55555555-5555-4555-8555-555555555555", state: "PARSED", dedupeKey: "shared-fingerprint", dedupeClaimKey: "shared-fingerprint" }),
        expect.objectContaining({ id: "66666666-6666-4666-8666-666666666666", state: "CONFLICT", dedupeKey: "shared-fingerprint", dedupeClaimKey: null }),
        expect.objectContaining({ id: "77777777-7777-4777-8777-777777777777", state: "CONFLICT", accountId: null, dedupeKey: "legacy-preview", dedupeClaimKey: null }),
      ]);
    } finally {
      await client.$disconnect();
      const cleanup = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
      await cleanup.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
      await cleanup.$disconnect();
    }
  });
});

async function executeSqlScript(prisma: PrismaClient, script: string): Promise<void> {
  for (const statement of script.split(";")) {
    if (statement.trim()) await prisma.$executeRawUnsafe(statement);
  }
}
