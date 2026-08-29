import "server-only";

import { createHash } from "node:crypto";

import { createTransactionWriteCommand } from "../app/transactions/transaction-service";
import { getPrisma } from "../prisma";

export interface ManualTransactionRequest {
  readonly userId: string;
  readonly kind: "EXPENSE" | "INCOME" | "TRANSFER";
  readonly amount: string;
  readonly effectiveDate: string;
  readonly accountId: string;
  readonly counterAccountId?: string;
  readonly categoryId?: string;
  readonly merchant?: string;
  readonly notes?: string;
  readonly idempotencyKey: string;
}

export interface ManualTransactionWriter {
  create(request: ManualTransactionRequest): Promise<{ readonly id: string; readonly duplicate: boolean }>;
}

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function boundedMerchant(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const merchant = value.trim();
  if (merchant.length === 0 || merchant.length > 200) throw new RangeError("Merchant must be between 1 and 200 characters");
  return merchant;
}

export function createManualTransactionWriter(): ManualTransactionWriter {
  const prisma = getPrisma();
  return {
    async create(request) {
      const merchant = boundedMerchant(request.merchant);
      const transactionId = stableUuid(`manual-transaction:${request.userId}:${request.idempotencyKey}`);
      const accountIds = [request.accountId, request.counterAccountId].filter((id): id is string => id !== undefined);
      const accounts = await prisma.financialAccount.findMany({ where: { userId: request.userId, id: { in: accountIds } }, select: { id: true, userId: true, isSpendingAccount: true } });
      const source = accounts.find((account) => account.id === request.accountId);
      if (source === undefined) throw new RangeError("Source account is unavailable");
      const counter = request.kind === "TRANSFER"
        ? accounts.find((account) => account.id === request.counterAccountId)
        : await prisma.financialAccount.findFirst({ where: { userId: request.userId, accountType: "OTHER" }, select: { id: true, userId: true, isSpendingAccount: true } });
      if (counter === null || counter === undefined || counter.id === source.id) throw new RangeError("A distinct clearing or destination account is required");
      if (request.categoryId !== undefined) {
        const category = await prisma.category.findFirst({ where: { id: request.categoryId, userId: request.userId, isArchived: false }, select: { id: true } });
        if (category === null || request.kind !== "EXPENSE") throw new RangeError("Category is unavailable for this transaction");
      }
      const spendingAccountId = source.isSpendingAccount ? source.id : counter.isSpendingAccount ? counter.id : source.id;
      const spendingDirection = request.kind === "INCOME" || (request.kind === "TRANSFER" && spendingAccountId === counter.id) ? "DEBIT" as const : "CREDIT" as const;
      const debitAccountId = spendingDirection === "DEBIT" ? spendingAccountId : spendingAccountId === source.id ? counter.id : source.id;
      const creditAccountId = spendingDirection === "CREDIT" ? spendingAccountId : spendingAccountId === source.id ? counter.id : source.id;
      const command = createTransactionWriteCommand({
        userId: request.userId,
        idempotencyKey: request.idempotencyKey,
        transaction: { id: transactionId, kind: request.kind, state: "POSTED", amount: request.amount, currency: "LKR", effectiveDate: request.effectiveDate, expectedVersion: 0 },
        postings: [
          { id: stableUuid(`manual-posting:debit:${transactionId}`), accountId: debitAccountId, amount: request.amount, direction: "DEBIT", status: "CLEARED", expectedVersion: 0 },
          { id: stableUuid(`manual-posting:credit:${transactionId}`), accountId: creditAccountId, amount: request.amount, direction: "CREDIT", status: "CLEARED", expectedVersion: 0 },
        ],
      });
      return prisma.$transaction(async (tx) => {
        const existing = await tx.outboxEvent.findUnique({ where: { idempotencyKey: command.outbox.idempotencyKey }, select: { aggregateId: true } });
        if (existing !== null) {
          if (existing.aggregateId !== transactionId) throw new RangeError("Idempotency key is already used for another transaction");
          return Object.freeze({ id: transactionId, duplicate: true });
        }
        await tx.transaction.create({ data: { id: transactionId, userId: request.userId, kind: request.kind, state: "POSTED", amount: request.amount, currency: "LKR", effectiveDate: new Date(`${request.effectiveDate}T00:00:00.000Z`), notes: request.notes, source: "MANUAL", idempotencyKey: request.idempotencyKey } });
        await tx.transactionPosting.createMany({ data: command.postings.map((posting) => ({ id: posting.id, userId: request.userId, transactionId, accountId: posting.accountId, categoryId: request.kind === "EXPENSE" && posting.accountId === spendingAccountId ? request.categoryId : undefined, amount: posting.amount, direction: posting.direction, status: posting.status, merchant, effectiveDate: new Date(`${request.effectiveDate}T00:00:00.000Z`), notes: request.notes, source: "MANUAL" })) });
        await tx.auditLog.create({ data: { userId: request.userId, entityType: "Transaction", entityId: transactionId, action: command.audit.action, data: command.audit.payload } });
        await tx.outboxEvent.create({ data: { userId: request.userId, type: command.outbox.type, aggregateType: "Transaction", aggregateId: transactionId, idempotencyKey: command.outbox.idempotencyKey, payload: command.outbox.payload } });
        return Object.freeze({ id: transactionId, duplicate: false });
      });
    },
  };
}
