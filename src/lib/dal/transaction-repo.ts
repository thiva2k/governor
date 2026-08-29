import "server-only";

import type { PrismaClient, TransactionState } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";

interface CreateTransactionRepoOptions {
  prisma?: Pick<PrismaClient, "transaction">;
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
  findMany(query: TransactionListQuery): Promise<unknown[]>;
  findFirst(query: TransactionReadQuery): Promise<unknown | null>;
};

export function createTransactionRepo(options: CreateTransactionRepoOptions = {}): TransactionRepo {
  return {
    async findMany({ userId, state, take, skip }) {
      const prisma = options.prisma ?? getPrisma();
      return prisma.transaction.findMany({
        where: {
          userId,
          ...(state ? { state } : {}),
        },
        ...(take !== undefined ? { take } : {}),
        ...(skip !== undefined ? { skip } : {}),
      });
    },
    async findFirst({ id, userId }) {
      const prisma = options.prisma ?? getPrisma();
      return prisma.transaction.findFirst({
        where: {
          id,
          userId,
        },
      });
    },
  };
}
