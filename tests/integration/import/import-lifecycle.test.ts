import { describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";

import { createImportPreview, createImportCommitCommand } from "../../../src/lib/app/import/import-service";
import { createImportMapping } from "../../../src/lib/app/import/import-mapper";
import { PrismaClient } from "../../../src/generated/prisma/client";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  account: "22222222-2222-4222-8222-222222222222",
  batch: "33333333-3333-4333-8333-333333333333",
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
    });
    const retry = createImportCommitCommand({
      userId: ids.owner,
      batch: { id: ids.batch, userId: ids.owner, state: "REVIEWING", version: 4 },
      preview,
      selectedRowIds: [preview.rows[0]!.id, preview.rows[2]!.id],
      idempotencyKey: input.idempotencyKey,
    });

    expect(retry).toEqual(command);
    expect(command.atomic).toBe(true);
    expect(command.batch).toMatchObject({ expectedState: "REVIEWING", expectedVersion: 4, nextState: "COMMITTED", nextVersion: 5 });
    expect(command.transactions).toHaveLength(2);
    expect(command.transactions.every((transaction) => transaction.postings.length === 2 && transaction.postings[0]?.amount === transaction.postings[1]?.amount)).toBe(true);
    expect(command.outbox).toMatchObject({ idempotencyKey: input.idempotencyKey, effectiveLocalDate: "2026-08-30" });
    expect(() => createImportCommitCommand({ ...command.input, selectedRowIds: [preview.rows[1]!.id] })).toThrow("importable");
  });
});

const databaseUrl = process.env.DATABASE_URL;
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("PostgreSQL import lifecycle persistence", () => {
  it("keeps retry keys unique while retaining same-batch duplicate rows for explicit review", async () => {
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
    const suffix = crypto.randomUUID();
    const user = await prisma.user.create({ data: { email: `task11-${suffix}@example.test` } });
    const account = await prisma.financialAccount.create({ data: { userId: user.id, name: "Task 11 account", accountType: "SPENDING" } });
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
      await prisma.importRow.createMany({
        data: [
          { importBatchId: batch.id, accountId: account.id, fingerprint: "same-fingerprint", amount: "1.00", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), raw: {}, state: "PARSED" },
          { importBatchId: batch.id, accountId: account.id, fingerprint: "same-fingerprint", amount: "1.00", effectiveDate: new Date("2026-08-29T00:00:00.000Z"), raw: {}, state: "CONFLICT", userLocked: true, conflictDecision: "SKIP" },
        ],
      });
      expect(await prisma.importRow.count({ where: { importBatchId: batch.id } })).toBe(2);
      await expect(prisma.importBatch.create({ data: { userId: user.id, idempotencyKey: batch.idempotencyKey, uploadDigest: `sha256:retry-${suffix}`, mapping: {}, effectiveLocalDate: new Date("2026-08-29T00:00:00.000Z") } })).rejects.toThrow();
    } finally {
      await prisma.importBatch.delete({ where: { id: batch.id } });
      await prisma.financialAccount.delete({ where: { id: account.id } });
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  });
});
