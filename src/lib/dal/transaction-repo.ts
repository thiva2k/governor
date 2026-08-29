import "server-only";

import type { Prisma, PrismaClient, TransactionKind, TransactionState, TransactionSource } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";

interface CreateTransactionRepoOptions {
  prisma?: Pick<PrismaClient, "transaction">;
}

const transactionSelect = {
  id: true,
  kind: true,
  state: true,
  amount: true,
  currency: true,
  effectiveDate: true,
  notes: true,
  source: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TransactionSelect;

export interface TransactionMinimalDto {
  readonly id: string;
  readonly kind: TransactionKind;
  readonly state: TransactionState;
  readonly amount: string;
  readonly currency: string;
  readonly effectiveDate: Date;
  readonly notes: string | null;
  readonly source: TransactionSource;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface TransactionListQuery {
  userId: string;
  state?: TransactionState;
  take?: number;
  skip?: number;
}

export interface TransactionReadQuery {
  id: string;
  userId: string;
}

type TransactionRepo = {
  findMany(query: TransactionListQuery): Promise<TransactionMinimalDto[]>;
  findFirst(query: TransactionReadQuery): Promise<TransactionMinimalDto | null>;
};

export function createTransactionRepo(options: CreateTransactionRepoOptions = {}): TransactionRepo {
  type TransactionRow = Prisma.TransactionGetPayload<{ select: typeof transactionSelect }>;

  function project(row: TransactionRow): TransactionMinimalDto {
    return {
      id: row.id,
      kind: row.kind,
      state: row.state,
      amount: row.amount.toFixed(2),
      currency: row.currency,
      effectiveDate: row.effectiveDate,
      notes: row.notes,
      source: row.source,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  return {
    async findMany({ userId, state, take, skip }) {
      const prisma = options.prisma ?? getPrisma();
      const rows = await prisma.transaction.findMany({
        select: transactionSelect,
        where: {
          userId,
          ...(state ? { state } : {}),
        },
        ...(take !== undefined ? { take } : {}),
        ...(skip !== undefined ? { skip } : {}),
      });
      return rows.map(project);
    },
    async findFirst({ id, userId }) {
      const prisma = options.prisma ?? getPrisma();
      const row = await prisma.transaction.findFirst({
        where: {
          id,
          userId,
        },
        select: transactionSelect,
      });
      if (!row) {
        return null;
      }
      return project(row as TransactionRow);
    },
  };
}
