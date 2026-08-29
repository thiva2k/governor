import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { PolicyError, assertOwnerMatch, assertSessionOwner, createPolicyFailure } from "../../../src/lib/policy/owner-policy";
import { createAccountRepo } from "../../../src/lib/dal/account-repo";
import { createNotificationRepo } from "../../../src/lib/dal/notification-repo";
import { createTransactionRepo } from "../../../src/lib/dal/transaction-repo";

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
    const prisma = { transaction: transactionModel } as never;
    const repo = createTransactionRepo({ prisma });

    await repo.findMany({ userId: validOwnerId, take: 5 });
    expect(transactionModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: validOwnerId }),
      }),
    );

    await repo.findFirst({ userId: validOwnerId, id: "tx-123" });
    expect(transactionModel.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "tx-123", userId: validOwnerId }),
      }),
    );
  });

  it("adds user ownership filter to account read queries", async () => {
    const accountModel = {
      findMany: vi.fn().mockResolvedValue([]),
    };
    const prisma = { financialAccount: accountModel } as never;
    const repo = createAccountRepo({ prisma });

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
    const prisma = { notification: notificationModel } as never;
    const repo = createNotificationRepo({ prisma });

    await repo.findMany({ userId: validOwnerId, limit: 20 });
    expect(notificationModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: validOwnerId }),
      }),
    );
  });

  it("fails transaction-account archive without owner/version match and writes audit in one transaction", async () => {
    const updates: string[] = [];
    const accountUpdate = vi.fn().mockImplementation(async () => {
      updates.push("accountUpdate");
      return { count: 1 };
    });
    const auditCreate = vi.fn().mockImplementation(async () => {
      updates.push("auditCreate");
      return { id: "audit-1" };
    });
    type AccountTx = {
      financialAccount: {
        updateMany: typeof accountUpdate;
      };
      auditLog: {
        create: typeof auditCreate;
      };
    };
    const tx: AccountTx = {
      financialAccount: { updateMany: accountUpdate },
      auditLog: { create: auditCreate },
    };
    const prisma = {
      financialAccount: tx.financialAccount,
      auditLog: tx.auditLog,
      $transaction: vi.fn(async (fn: (transactionTx: AccountTx) => Promise<unknown>) => fn(tx)),
    };
    const repo = createAccountRepo({ prisma: prisma as never });

    await repo.archiveAccount({ id: "account-1", userId: validOwnerId, version: 2 });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(accountUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "account-1",
          userId: validOwnerId,
          version: 2,
        }),
      }),
    );
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: validOwnerId,
          entityType: "Account",
          entityId: "account-1",
          action: "account.archive",
          data: expect.not.objectContaining({ accountNumber: expect.any(String) }),
        }),
      }),
    );
    expect(updates).toEqual(["accountUpdate", "auditCreate"]);
  });

  it("rejects account archive when owner/version do not match", async () => {
    const accountUpdate = vi.fn().mockResolvedValue({ count: 0 });
    type AccountTx = {
      financialAccount: {
        updateMany: typeof accountUpdate;
      };
      auditLog: {
        create: ReturnType<typeof vi.fn>;
      };
    };
    const tx: AccountTx = {
      financialAccount: { updateMany: accountUpdate },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      financialAccount: tx.financialAccount,
      auditLog: tx.auditLog,
      $transaction: vi.fn(async (fn: (transactionTx: AccountTx) => Promise<unknown>) => fn(tx)),
    };
    const repo = createAccountRepo({ prisma: prisma as never });

    await expect(repo.archiveAccount({ id: "account-1", userId: validOwnerId, version: 2 })).rejects.toMatchObject({
      status: 409,
      code: "VERSION_MISMATCH",
    });
  });

  it("fails notification cancel without owner/version match and writes audit in one transaction", async () => {
    const updates: string[] = [];
    const notificationUpdate = vi.fn().mockImplementation(async () => {
      updates.push("notificationUpdate");
      return { count: 1 };
    });
    const auditCreate = vi.fn().mockImplementation(async () => {
      updates.push("auditCreate");
      return { id: "audit-1" };
    });
    type NotificationTx = {
      notification: {
        updateMany: typeof notificationUpdate;
      };
      auditLog: {
        create: typeof auditCreate;
      };
    };
    const tx: NotificationTx = {
      notification: { updateMany: notificationUpdate },
      auditLog: { create: auditCreate },
    };
    const prisma = {
      notification: tx.notification,
      auditLog: tx.auditLog,
      $transaction: vi.fn(async (fn: (transactionTx: NotificationTx) => Promise<unknown>) => fn(tx)),
    };
    const repo = createNotificationRepo({ prisma: prisma as never });

    await repo.cancelNotification({ id: "notification-1", userId: validOwnerId, version: 3 });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(notificationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "notification-1",
          userId: validOwnerId,
          version: 3,
        }),
      }),
    );
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: validOwnerId,
          entityType: "Notification",
          entityId: "notification-1",
          action: "notification.cancel",
          data: expect.not.objectContaining({ accountNumber: expect.any(String) }),
        }),
      }),
    );
    expect(updates).toEqual(["notificationUpdate", "auditCreate"]);
  });

  it("rejects notification cancel when owner/version do not match", async () => {
    const notificationUpdate = vi.fn().mockResolvedValue({ count: 0 });
    type NotificationTx = {
      notification: {
        updateMany: typeof notificationUpdate;
      };
      auditLog: {
        create: ReturnType<typeof vi.fn>;
      };
    };
    const tx: NotificationTx = {
      notification: { updateMany: notificationUpdate },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      notification: tx.notification,
      auditLog: tx.auditLog,
      $transaction: vi.fn(async (fn: (transactionTx: NotificationTx) => Promise<unknown>) => fn(tx)),
    };
    const repo = createNotificationRepo({ prisma: prisma as never });

    await expect(repo.cancelNotification({ id: "notification-1", userId: validOwnerId, version: 3 })).rejects.toMatchObject({
      status: 409,
      code: "VERSION_MISMATCH",
    });
  });

  it("exports typed policy failures", () => {
    const notFound = createPolicyFailure(422, "INVALID_INPUT", "bad");
    expect(notFound).toMatchObject({ status: 422, code: "INVALID_INPUT", kind: "policy" });
    expect(new PolicyError(notFound).status).toBe(422);
  });
});
