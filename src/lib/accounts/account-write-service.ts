import "server-only";

import { createHash } from "node:crypto";

import { getPrisma } from "../prisma";

export interface AccountSaveRequest {
  readonly userId: string;
  readonly id?: string;
  readonly name: string;
  readonly bank?: string;
  readonly accountType: "SPENDING" | "SAVINGS" | "CASH" | "CREDIT" | "OTHER";
  readonly currentBalance: string;
  readonly isSpendingAccount: boolean;
  readonly isSavingsAccount: boolean;
  readonly isProtectedSavings: boolean;
  readonly syncStatus: "MANUAL" | "DISCONNECTED";
  readonly expectedVersion?: number;
  readonly idempotencyKey: string;
}

export interface AccountWriter { save(request: AccountSaveRequest): Promise<{ readonly id: string; readonly duplicate: boolean }>; }

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function createAccountWriter(): AccountWriter {
  const prisma = getPrisma();
  return {
    async save(request) {
      const id = request.id ?? stableUuid(`account:${request.userId}:${request.idempotencyKey}`);
      if (request.isProtectedSavings && !request.isSavingsAccount) throw new RangeError("Protected accounts must be savings accounts");
      return prisma.$transaction(async (tx) => {
        const outboxKey = `account:${request.idempotencyKey}`;
        const existingEvent = await tx.outboxEvent.findUnique({ where: { idempotencyKey: outboxKey }, select: { aggregateId: true } });
        if (existingEvent !== null) {
          if (existingEvent.aggregateId !== id) throw new RangeError("Idempotency key is already used for another account");
          return Object.freeze({ id, duplicate: true });
        }
        if (request.isSpendingAccount) {
          const spending = await tx.financialAccount.findFirst({ where: { userId: request.userId, isSpendingAccount: true, id: { not: id } }, select: { id: true } });
          if (spending !== null) throw new RangeError("Only one spending account may be active");
        }
        if (request.id === undefined) {
          await tx.financialAccount.create({ data: { id, userId: request.userId, name: request.name, bank: request.bank, accountType: request.accountType, currentBalance: request.currentBalance, isSpendingAccount: request.isSpendingAccount, isSavingsAccount: request.isSavingsAccount, isProtectedSavings: request.isProtectedSavings, syncProvider: "MANUAL", syncStatus: request.syncStatus } });
        } else {
          const updated = await tx.financialAccount.updateMany({ where: { id, userId: request.userId, version: request.expectedVersion }, data: { name: request.name, bank: request.bank, accountType: request.accountType, currentBalance: request.currentBalance, isSpendingAccount: request.isSpendingAccount, isSavingsAccount: request.isSavingsAccount, isProtectedSavings: request.isProtectedSavings, syncStatus: request.syncStatus, version: { increment: 1 } } });
          if (updated.count !== 1) throw new RangeError("Account version is stale");
        }
        const action = request.id === undefined ? "account.created" : "account.updated";
        await tx.auditLog.create({ data: { userId: request.userId, entityType: "FinancialAccount", entityId: id, action, data: { expectedVersion: request.expectedVersion ?? 0 } } });
        await tx.outboxEvent.create({ data: { userId: request.userId, type: action, aggregateType: "FinancialAccount", aggregateId: id, idempotencyKey: outboxKey, payload: { id, action } } });
        return Object.freeze({ id, duplicate: false });
      });
    },
  };
}
