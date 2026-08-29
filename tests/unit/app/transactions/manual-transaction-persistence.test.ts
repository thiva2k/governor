import { describe, expect, it, vi } from "vitest";

import { MoneyValue } from "../../../../src/lib/domain/money";

vi.mock("server-only", () => ({}));

const { prisma } = vi.hoisted(() => {
  const tx = {
    financialAccount: {
      findMany: vi.fn().mockResolvedValue([
        { id: "11111111-2222-4333-8444-bbbbbbbbbbbb", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa", isSpendingAccount: true },
        { id: "11111111-2222-4333-8444-cccccccccccc", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa", isSpendingAccount: false },
      ]),
      findFirst: vi.fn().mockResolvedValue({ id: "11111111-2222-4333-8444-dddddddddddd", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa", isSpendingAccount: false }),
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

  it.each([
    ["INCOME", "DEBIT"],
    ["EXPENSE", "CREDIT"],
    ["TRANSFER", "CREDIT"],
  ] as const)("places the spending leg of %s on %s and keeps the posting set balanced", async (kind, expectedSpendingDirection) => {
    vi.clearAllMocks();
    const categoryId = "11111111-2222-4333-8444-eeeeeeeeeeee";
    prisma.category.findFirst.mockResolvedValue({ id: categoryId });
    await createManualTransactionWriter().create({
      userId: "11111111-2222-4333-8444-aaaaaaaaaaaa",
      kind,
      amount: "1200.00",
      effectiveDate: "2026-08-29",
      accountId: "11111111-2222-4333-8444-bbbbbbbbbbbb",
      ...(kind === "TRANSFER" ? { counterAccountId: "11111111-2222-4333-8444-cccccccccccc" } : {}),
      ...(kind === "EXPENSE" ? { categoryId } : {}),
      idempotencyKey: `manual-${kind.toLowerCase()}-direction`,
    });

    const data = prisma.transactionPosting.createMany.mock.calls.at(-1)?.[0].data as readonly { accountId: string; amount: string; direction: string; categoryId?: string }[];
    const spending = data.find((posting) => posting.accountId === "11111111-2222-4333-8444-bbbbbbbbbbbb");
    expect(spending).toMatchObject({ amount: "1200.00", direction: expectedSpendingDirection });
    expect(spending?.categoryId).toBe(kind === "EXPENSE" ? categoryId : undefined);
    expect(data).toHaveLength(2);
    const total = (direction: string) => data.filter((posting) => posting.direction === direction).reduce((sum, posting) => sum.add(MoneyValue.parse(posting.amount)), MoneyValue.parse("0.00")).raw;
    expect(total("DEBIT")).toBe("1200.00");
    expect(total("CREDIT")).toBe("1200.00");
  });

  it("places a transfer into the spending account on the DEBIT leg", async () => {
    vi.clearAllMocks();
    prisma.financialAccount.findMany.mockResolvedValue([
      { id: "11111111-2222-4333-8444-cccccccccccc", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa", isSpendingAccount: false },
      { id: "11111111-2222-4333-8444-bbbbbbbbbbbb", userId: "11111111-2222-4333-8444-aaaaaaaaaaaa", isSpendingAccount: true },
    ]);
    await createManualTransactionWriter().create({
      userId: "11111111-2222-4333-8444-aaaaaaaaaaaa",
      kind: "TRANSFER",
      amount: "1200.00",
      effectiveDate: "2026-08-29",
      accountId: "11111111-2222-4333-8444-cccccccccccc",
      counterAccountId: "11111111-2222-4333-8444-bbbbbbbbbbbb",
      idempotencyKey: "manual-transfer-in-direction",
    });

    const data = prisma.transactionPosting.createMany.mock.calls.at(-1)?.[0].data as readonly { accountId: string; direction: string }[];
    expect(data.find((posting) => posting.accountId === "11111111-2222-4333-8444-bbbbbbbbbbbb")?.direction).toBe("DEBIT");
    expect(data.find((posting) => posting.accountId === "11111111-2222-4333-8444-cccccccccccc")?.direction).toBe("CREDIT");
  });
});
