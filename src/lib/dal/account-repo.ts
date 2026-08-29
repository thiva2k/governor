import "server-only";

import type { PrismaClient } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";

type AccountPrisma = Pick<PrismaClient, "financialAccount">;

interface CreateAccountRepoOptions {
  prisma?: AccountPrisma;
}

export interface AccountListQuery {
  userId: string;
  isSpendingAccount?: boolean;
  take?: number;
}

type AccountRepo = {
  findMany(query: AccountListQuery): Promise<unknown[]>;
};

export function createAccountRepo(options: CreateAccountRepoOptions = {}): AccountRepo {
  const prisma = options.prisma ?? getPrisma();

  return {
    async findMany({ userId, isSpendingAccount, take }) {
      return prisma.financialAccount.findMany({
        where: {
          userId,
          ...(isSpendingAccount !== undefined ? { isSpendingAccount } : {}),
        },
        ...(take !== undefined ? { take } : {}),
      });
    },
  };
}
