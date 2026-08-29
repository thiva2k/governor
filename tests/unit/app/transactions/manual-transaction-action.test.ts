import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../src/lib/policy/server-action-auth.ts", () => ({ authorizeSessionOwner: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../../../src/lib/prisma.ts", () => ({ getPrisma: vi.fn() }));

import { createManualTransactionAction } from "../../../../src/app/(app)/transactions/actions";

const owner = "11111111-2222-4333-8444-aaaaaaaaaaaa";

function form(entries: readonly [string, string][]): FormData {
  const value = new FormData();
  for (const [name, entry] of entries) value.set(name, entry);
  return value;
}

describe("manual transaction action", () => {
  it("fails closed before owner-scoped account lookup", async () => {
    const transactions = { create: vi.fn() };

    await expect(createManualTransactionAction(form([]), { authOwner: async () => null, transactions })).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(transactions.create).not.toHaveBeenCalled();
  });

  it("passes only validated form data and the authenticated owner to the transaction writer", async () => {
    const transactions = { create: vi.fn().mockResolvedValue({ id: "tx-id", duplicate: false }) };

    await createManualTransactionAction(form([
      ["kind", "TRANSFER"], ["amount", "1200.00"], ["effectiveDate", "2026-08-29"],
      ["accountId", "11111111-2222-4333-8444-bbbbbbbbbbbb"], ["counterAccountId", "11111111-2222-4333-8444-cccccccccccc"],
      ["merchant", "  Acme Market  "], ["idempotencyKey", "manual-transfer-1"], ["ownerId", "forged"],
    ]), { authOwner: async () => owner, transactions });

    expect(transactions.create).toHaveBeenCalledWith(expect.objectContaining({ userId: owner, kind: "TRANSFER", amount: "1200.00", merchant: "Acme Market", idempotencyKey: "manual-transfer-1" }));
    expect(transactions.create).not.toHaveBeenCalledWith(expect.objectContaining({ userId: "forged" }));
  });

  it("rejects a merchant longer than the bounded manual-entry limit", async () => {
    const transactions = { create: vi.fn() };
    const merchant = "x".repeat(201);

    await expect(createManualTransactionAction(form([
      ["kind", "EXPENSE"], ["amount", "12.34"], ["effectiveDate", "2026-08-29"],
      ["accountId", "11111111-2222-4333-8444-bbbbbbbbbbbb"], ["merchant", merchant], ["idempotencyKey", "merchant-too-long"],
    ]), { authOwner: async () => owner, transactions })).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(transactions.create).not.toHaveBeenCalled();
  });

  it("rejects malformed money and incomplete transfers before a write", async () => {
    const transactions = { create: vi.fn() };
    await expect(createManualTransactionAction(form([["kind", "TRANSFER"], ["amount", "12.345"], ["effectiveDate", "2026-08-29"], ["accountId", "bad"], ["idempotencyKey", "bad-money"]]), { authOwner: async () => owner, transactions })).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(transactions.create).not.toHaveBeenCalled();
  });
});
