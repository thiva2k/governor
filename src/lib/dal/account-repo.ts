import "server-only";

import type { PrismaClient, SyncStatus } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";
import { assertVersionMatch } from "../policy/owner-policy";

type AccountPrisma = Pick<PrismaClient, "financialAccount" | "auditLog" | "$transaction">;

interface CreateAccountRepoOptions {
  prisma?: AccountPrisma;
}

export interface AccountListQuery {
  userId: string;
  isSpendingAccount?: boolean;
  take?: number;
}

export interface ArchiveAccountCommand {
  id: string;
  userId: string;
  version: number;
}

type AccountRepo = {
  findMany(query: AccountListQuery): Promise<unknown[]>;
  archiveAccount(command: ArchiveAccountCommand): Promise<void>;
};

export function createAccountRepo(options: CreateAccountRepoOptions = {}): AccountRepo {
  return {
    async findMany({ userId, isSpendingAccount, take }) {
      const prisma = options.prisma ?? getPrisma();
      return prisma.financialAccount.findMany({
        where: {
          userId,
          ...(isSpendingAccount !== undefined ? { isSpendingAccount } : {}),
        },
        ...(take !== undefined ? { take } : {}),
      });
    },
    async archiveAccount({ id, userId, version }) {
      const prisma = options.prisma ?? getPrisma();

      await prisma.$transaction(async (tx: Pick<PrismaClient, "financialAccount" | "auditLog">) => {
        const result = await tx.financialAccount.updateMany({
          where: { id, userId, version },
          data: {
            syncStatus: "ERROR" as SyncStatus,
            version: { increment: 1 },
          },
        });

        assertVersionMatch(result.count, "version mismatch on account archive");

        await tx.auditLog.create({
          data: {
            userId,
            entityType: "Account",
            entityId: id,
            action: "account.archive",
            data: {
              id,
              version,
              newSyncStatus: "ERROR",
            },
          },
        });
      });
    },
  };
}
