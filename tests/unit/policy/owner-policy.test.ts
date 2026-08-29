import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { PolicyError, assertOwnerMatch, assertSessionOwner, createPolicyFailure } from "../../../src/lib/policy/owner-policy";
import { createAccountRepo } from "../../../src/lib/dal/account-repo";
import { createNotificationRepo } from "../../../src/lib/dal/notification-repo";
import { createTransactionRepo } from "../../../src/lib/dal/transaction-repo";
import type { TransactionKind } from "../../../src/generated/prisma/client";
import { Prisma } from "../../../src/generated/prisma/client";

const validOwnerId = "11111111-2222-4333-8444-aaaaaaaaaaaa";

describe("owner-policy", () => {
  function expectPolicyFailure(
    thunk: () => unknown,
    status: number,
    code: string,
    context?: { resource?: string; count?: string },
  ) {
    try {
      thunk();
      expect.unreachable("Expected policy failure");
    } catch (error) {
      expect(error).toMatchObject({
        status,
        code,
      });
      if (context !== undefined) {
        expect(error).toMatchObject({ context });
      }
    }
  }

  it("fails closed on unauthenticated or malformed session", () => {
    expectPolicyFailure(() => assertSessionOwner(null), 401, "UNAUTHENTICATED");
    expectPolicyFailure(() => assertSessionOwner({}), 401, "UNAUTHENTICATED");
    expectPolicyFailure(() => assertSessionOwner({ user: {} }), 422, "INVALID_INPUT");
    expectPolicyFailure(() => assertSessionOwner({ user: { id: "not-a-uuid" } }), 422, "INVALID_INPUT");
  });

  it("rejects owner mismatch as forbidden", () => {
    expectPolicyFailure(
      () => assertOwnerMatch("owner-a", "owner-b", "transaction"),
      403,
      "FORBIDDEN",
      { resource: "transaction" },
    );
  });

  it("adds user ownership filter to transaction list and read queries", async () => {
    const transactionModel = {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    };
    const prisma = { transaction: transactionModel } as unknown as { transaction: typeof transactionModel };
    const repo = createTransactionRepo({ prisma: prisma as never });

    await repo.findMany({ userId: validOwnerId, take: 5 });
    expect(transactionModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: validOwnerId }),
        select: expect.objectContaining({
          id: true,
          kind: true,
          state: true,
          amount: true,
          currency: true,
          effectiveDate: true,
          notes: true,
          source: true,
          createdAt: true,
          updatedAt: true,
          version: true,
        }),
      }),
    );

    const listCall = transactionModel.findMany.mock.calls[0]?.[0] as {
      select?: Record<string, unknown>;
    };
    expect(listCall.select).toBeDefined();
    expect(listCall.select).not.toHaveProperty("userId");
    expect(listCall.select).not.toHaveProperty("idempotencyKey");

    await repo.findFirst({ userId: validOwnerId, id: "tx-123" });
    expect(transactionModel.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "tx-123", userId: validOwnerId }),
        select: expect.objectContaining({
          id: true,
          kind: true,
          state: true,
          amount: true,
          currency: true,
          effectiveDate: true,
          notes: true,
          source: true,
          createdAt: true,
          updatedAt: true,
          version: true,
        }),
      }),
    );

    const readCall = transactionModel.findFirst.mock.calls[0]?.[0] as {
      select?: Record<string, unknown>;
    };
    expect(readCall.select).toBeDefined();
    expect(readCall.select).not.toHaveProperty("userId");
    expect(readCall.select).not.toHaveProperty("idempotencyKey");
  });

  it("adds user ownership filter to account read queries", async () => {
    const accountModel = {
      findMany: vi.fn().mockResolvedValue([]),
    };
    const prisma = { financialAccount: accountModel } as unknown as { financialAccount: typeof accountModel };
    const repo = createAccountRepo({ prisma: prisma as never });

    await repo.findMany({ userId: validOwnerId, take: 10 });
    expect(accountModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: validOwnerId }),
      }),
    );
  });

  it("adds user ownership filter to notification read queries", async () => {
    const notificationModel = {
      findMany: vi.fn().mockResolvedValue([]),
    };
    const prisma = { notification: notificationModel } as unknown as { notification: typeof notificationModel };
    const repo = createNotificationRepo({ prisma: prisma as never });

    await repo.findMany({ userId: validOwnerId, limit: 20 });
    expect(notificationModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: validOwnerId }),
      }),
    );
  });

  it("maps transaction rows to minimal DTOs without exposing internal ownership data", async () => {
    const sensitiveTransaction = {
      id: "tx-1",
      kind: "INCOME" as TransactionKind,
      state: "POSTED",
      amount: new Prisma.Decimal("1234.50"),
      currency: "LKR",
      effectiveDate: new Date("2026-08-29T00:00:00.000Z"),
      notes: "read only test",
      source: "MANUAL",
      version: 7,
      createdAt: new Date("2026-08-29T00:00:00.000Z"),
      updatedAt: new Date("2026-08-29T01:00:00.000Z"),
      userId: validOwnerId,
      idempotencyKey: "should-not-exist",
    };
    const transactionModel = {
      findMany: vi.fn().mockResolvedValue([sensitiveTransaction]),
      findFirst: vi.fn().mockResolvedValue(sensitiveTransaction),
    };
    const prisma = { transaction: transactionModel } as unknown as { transaction: typeof transactionModel };
    const repo = createTransactionRepo({ prisma: prisma as never });

    const [listedTransaction] = (await repo.findMany({ userId: validOwnerId })) as unknown as Array<
      Record<string, unknown>
    >;
    const readTransaction = (await repo.findFirst({ userId: validOwnerId, id: "tx-1" })) as
      | (Record<string, unknown> | null);

    expect(listedTransaction).toMatchObject({
      id: sensitiveTransaction.id,
      kind: sensitiveTransaction.kind,
      state: sensitiveTransaction.state,
      amount: "1234.50",
      currency: sensitiveTransaction.currency,
      effectiveDate: sensitiveTransaction.effectiveDate,
      notes: sensitiveTransaction.notes,
      source: sensitiveTransaction.source,
      version: sensitiveTransaction.version,
      createdAt: sensitiveTransaction.createdAt,
      updatedAt: sensitiveTransaction.updatedAt,
    });
    expect(typeof listedTransaction.amount).toBe("string");
    expect(listedTransaction).not.toHaveProperty("userId");
    expect(listedTransaction).not.toHaveProperty("idempotencyKey");
    expect(readTransaction).not.toHaveProperty("userId");
    expect(readTransaction).not.toHaveProperty("idempotencyKey");
    const listedSerialized = JSON.parse(JSON.stringify(listedTransaction));
    const readSerialized = JSON.parse(JSON.stringify(readTransaction));
    expect(listedSerialized.amount).toBe("1234.50");
    expect(readSerialized.amount).toBe("1234.50");
  });

  it("does not expose caller mutation surfaces on account repository", async () => {
    const accountModel = {
      findMany: vi.fn().mockResolvedValue([]),
    };
    const prisma = { financialAccount: accountModel } as never;
    const repo = createAccountRepo({ prisma });
    expect("archiveAccount" in repo).toBe(false);
  });

  it("does not expose caller mutation surfaces on notification repository", async () => {
    const notificationModel = {
      findMany: vi.fn().mockResolvedValue([]),
    };
    const prisma = { notification: notificationModel } as never;
    const repo = createNotificationRepo({ prisma });
    expect("cancelNotification" in repo).toBe(false);
  });

  it("exports typed policy failures", () => {
    const notFound = createPolicyFailure(422, "INVALID_INPUT", "bad");
    expect(notFound).toMatchObject({ status: 422, code: "INVALID_INPUT", kind: "policy" });
    expect(new PolicyError(notFound).status).toBe(422);
  });
});
