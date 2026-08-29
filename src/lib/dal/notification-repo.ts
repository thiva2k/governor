import "server-only";

import type { NotificationState } from "../../generated/prisma/client";
import type { PrismaClient } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";

type NotificationPrisma = Pick<PrismaClient, "notification">;

interface CreateNotificationRepoOptions {
  prisma?: NotificationPrisma;
}

export interface NotificationListQuery {
  userId: string;
  state?: NotificationState;
  limit?: number;
}

type NotificationRepo = {
  findMany(query: NotificationListQuery): Promise<unknown[]>;
};

export function createNotificationRepo(options: CreateNotificationRepoOptions = {}): NotificationRepo {
  const prisma = options.prisma ?? getPrisma();

  return {
    async findMany({ userId, state, limit }) {
      return prisma.notification.findMany({
        where: {
          userId,
          ...(state ? { state } : {}),
        },
        ...(limit !== undefined ? { take: limit } : {}),
      });
    },
  };
}
