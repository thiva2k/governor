import { describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";

import { createImportPreview, createImportCommitCommand, persistImportRowWithDedupeClaim } from "../../../src/lib/app/import/import-service";
import { createImportMapping } from "../../../src/lib/app/import/import-mapper";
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
      idempotencyKey: input.idempotencyKey,
      occurredAt: "2026-08-29T10:00:00.000Z",
      accounts: { target: { id: ids.account, userId: ids.owner }, counter: { id: ids.counterAccount, userId: ids.owner } },
    });
    const retry = createImportCommitCommand({
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING", version: 4 },
      preview,
      selectedRowIds: [preview.rows[0]!.id, preview.rows[2]!.id],
      idempotencyKey: input.idempotencyKey,
      occurredAt: "2026-08-29T10:00:00.000Z",
      accounts: { target: { id: ids.account, userId: ids.owner }, counter: { id: ids.counterAccount, userId: ids.owner } },
    });

    expect(retry).toEqual(command);
    expect(command.atomic).toBe(true);
    expect(command.batch).toMatchObject({ expectedState: "REVIEWING", expectedVersion: 4, nextState: "COMMITTED", nextVersion: 5 });
    expect(command.transactions).toHaveLength(2);
    expect(command.transactions.every((transaction) => transaction.header.idempotencyKey && transaction.postings.length === 2 && transaction.postings[0]?.amount === transaction.postings[1]?.amount && transaction.postings.some((posting) => posting.accountId === ids.account) && transaction.postings.some((posting) => posting.accountId === ids.counterAccount))).toBe(true);
    expect(command.outbox).toMatchObject({ idempotencyKey: input.idempotencyKey, effectiveLocalDate: "2026-08-30" });
    expect(() => createImportCommitCommand({ ...command.input, selectedRowIds: [preview.rows[1]!.id] })).toThrow("importable");
    expect(() => createImportCommitCommand({ ...command.input, accounts: { target: { id: ids.account, userId: ids.owner }, counter: { id: ids.counterAccount, userId: "22222222-2222-4222-8222-222222222222" } } })).toThrow("owner");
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
      const row = { id: crypto.randomUUID(), importBatchId: batch.id, accountId: account.id, provider: "MANUAL" as const, dedupeKey: "manual:dedupe-1", fingerprint: "same-fingerprint", amount: "1.00", effectiveDate: "2026-08-29", raw: {} };
      await expect(persistImportRowWithDedupeClaim(prisma, row)).resolves.toMatchObject({ state: "PARSED" });
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), fingerprint: "different-fingerprint" })).resolves.toMatchObject({ state: "CONFLICT" });
      const secondBatch = await prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: `task11-second-${suffix}`, uploadDigest: `sha256:second-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: secondBatch.id })).resolves.toMatchObject({ state: "CONFLICT" });
      const [parallelOne, parallelTwo] = await Promise.all(["one", "two"].map((label) => prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: `task11-parallel-${label}-${suffix}`, uploadDigest: `sha256:parallel-${label}-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } })));
      const concurrent = await Promise.allSettled([
        persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: parallelOne.id, dedupeKey: "manual:parallel" }),
        persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: parallelTwo.id, dedupeKey: "manual:parallel" }),
      ]);
      expect(concurrent).toEqual(expect.arrayContaining([expect.objectContaining({ status: "fulfilled", value: expect.objectContaining({ state: "PARSED" }) }), expect.objectContaining({ status: "fulfilled", value: expect.objectContaining({ state: "CONFLICT" }) })]));
      const otherBatch = await prisma.importBatch.create({ data: { userId: otherUser.id, idempotencyKey: `task11-other-${suffix}`, uploadDigest: `sha256:other-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
      await expect(persistImportRowWithDedupeClaim(prisma, { ...row, id: crypto.randomUUID(), importBatchId: otherBatch.id, accountId: otherAccount.id })).resolves.toMatchObject({ state: "PARSED" });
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
