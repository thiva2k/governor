import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { prisma } = vi.hoisted(() => {
  const tx = {
    financialAccount: {
      findMany: vi.fn().mockResolvedValue([
        { id: "11111111-2222-4333-8444-bbbbbbbbbbbb", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa" },
        { id: "11111111-2222-4333-8444-cccccccccccc", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa" },
      ]),
      findFirst: vi.fn().mockResolvedValue({ id: "11111111-2222-4333-8444-dddddddddddd", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa" }),
    },
    category: { findFirst: vi.fn().mockResolvedValue(null) },
    outboxEvent: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
    transaction: { create: vi.fn().mockResolvedValue({}) },
    transactionPosting: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  return { prisma: { ...tx, $transaction: vi.fn(async (callback: (value: typeof tx) => unknown) => callback(tx)) } };
});

vi.mock("../../../../src/lib/prisma.ts", () => ({ getPrisma: () => prisma }));

import { createManualTransactionWriter } from "../../../../src/lib/transactions/transaction-write-service";

describe("manual transaction persistence", () => {
  it("writes the merchant to every posting while retaining balanced transaction semantics", async () => {
    await createManualTransactionWriter().create({
      userId: "11111111-2222-4333-8444-aaaaaaaaaaaa",
      kind: "TRANSFER",
      amount: "1200.00",
      effectiveDate: "2026-08-29",
      accountId: "11111111-2222-4333-8444-bbbbbbbbbbbb",
      counterAccountId: "11111111-2222-4333-8444-cccccccccccc",
      merchant: "Acme Market",
      idempotencyKey: "manual-merchant-persistence",
    });

    expect(prisma.transactionPosting.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ merchant: "Acme Market", direction: "DEBIT" }),
        expect.objectContaining({ merchant: "Acme Market", direction: "CREDIT" }),
      ]),
    });
  });
});
