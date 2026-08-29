import "server-only";

import type { NotificationState } from "../../generated/prisma/client";
import type { PrismaClient } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";
import { assertVersionMatch } from "../policy/owner-policy";

type NotificationPrisma = Pick<PrismaClient, "notification" | "auditLog" | "$transaction">;

interface CreateNotificationRepoOptions {
  prisma?: NotificationPrisma;
}

export interface NotificationListQuery {
  userId: string;
  state?: NotificationState;
  limit?: number;
}

export interface CancelNotificationCommand {
  id: string;
  userId: string;
  version: number;
}

type NotificationRepo = {
  findMany(query: NotificationListQuery): Promise<unknown[]>;
  cancelNotification(command: CancelNotificationCommand): Promise<void>;
};

export function createNotificationRepo(options: CreateNotificationRepoOptions = {}): NotificationRepo {
  return {
    async findMany({ userId, state, limit }) {
      const prisma = options.prisma ?? getPrisma();
      return prisma.notification.findMany({
        where: {
          userId,
          ...(state ? { state } : {}),
        },
        ...(limit !== undefined ? { take: limit } : {}),
      });
    },
    async cancelNotification({ id, userId, version }) {
      const prisma = options.prisma ?? getPrisma();

      await prisma.$transaction(async (tx: Pick<PrismaClient, "notification" | "auditLog">) => {
        const result = await tx.notification.updateMany({
          where: {
            id,
            userId,
            version,
          },
          data: {
            state: "CANCELLED" as NotificationState,
            version: { increment: 1 },
          },
        });

        assertVersionMatch(result.count, "version mismatch on notification cancel");

        await tx.auditLog.create({
          data: {
            userId,
            entityType: "Notification",
            entityId: id,
            action: "notification.cancel",
            data: {
              id,
              version,
              newState: "CANCELLED",
            },
          },
        });
      });
    },
  };
}
