import { describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";

import { createImportPreview, createImportCommitCommand } from "../../../src/lib/app/import/import-service";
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
  it("enforces same-batch and cross-batch dedupe keys while allowing a different owner account", async () => {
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
      const row = { importBatchId: batch.id, accountId: account.id, provider: "MANUAL" as const, dedupeKey: "manual:dedupe-1", fingerprint: "same-fingerprint", amount: "1.00", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), raw: {}, state: "PARSED" as const };
      await prisma.importRow.create({ data: row });
      await expect(prisma.importRow.create({ data: { ...row, fingerprint: "different-fingerprint" } })).rejects.toThrow();
      const secondBatch = await prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: `task11-second-${suffix}`, uploadDigest: `sha256:second-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
      await expect(prisma.importRow.create({ data: { ...row, importBatchId: secondBatch.id } })).rejects.toThrow();
      const [parallelOne, parallelTwo] = await Promise.all(["one", "two"].map((label) => prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: `task11-parallel-${label}-${suffix}`, uploadDigest: `sha256:parallel-${label}-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } })));
      const concurrent = await Promise.allSettled([
        prisma.importRow.create({ data: { ...row, importBatchId: parallelOne.id, dedupeKey: "manual:parallel" } }),
        prisma.importRow.create({ data: { ...row, importBatchId: parallelTwo.id, dedupeKey: "manual:parallel" } }),
      ]);
      expect(concurrent.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(concurrent.filter((result) => result.status === "rejected")).toHaveLength(1);
      const otherBatch = await prisma.importBatch.create({ data: { userId: otherUser.id, idempotencyKey: `task11-other-${suffix}`, uploadDigest: `sha256:other-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } });
      await expect(prisma.importRow.create({ data: { ...row, importBatchId: otherBatch.id, accountId: otherAccount.id } })).resolves.toBeDefined();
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
