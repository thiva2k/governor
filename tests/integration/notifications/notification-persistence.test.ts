import fs from "node:fs";
import path from "node:path";

import { PrismaPg } from "@prisma/adapter-pg";
import { describe, expect, it } from "vitest";

import { PrismaClient } from "../../../src/generated/prisma/client";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const connectionString = process.env.AUTH_TEST_DATABASE_URL;
const prisma = connectionString ? new PrismaClient({ adapter: new PrismaPg({ connectionString }) }) : null;

describe("notification persistence contract", () => {
  it("adds a forward-only database-safe routine uniqueness key while preserving unlimited critical notifications", () => {
    const schema = read("prisma/schema.prisma");
    const migration = read("prisma/migrations/20260829_task13_notification_routine_key/migration.sql");
    expect(schema).toMatch(/routineKey\s+String\?\s+@unique/);
    expect(migration).toContain('ADD COLUMN "routineKey" TEXT');
    expect(migration).toContain('CREATE UNIQUE INDEX "Notification_routineKey_key"');
    expect(migration).toContain('WHERE "routineKey" IS NOT NULL');
  });

  it("has schema constraints for idempotency and all versioned notification/outbox records required by owner/state CAS", () => {
    const schema = read("prisma/schema.prisma");
    const migration = read("prisma/migrations/20260829_task13_notification_routine_key/migration.sql");
    const initialMigration = read("prisma/migrations/20260828_init_governor_mvp/migration.sql");
    for (const model of ["Notification", "NotificationDelivery", "OutboxEvent"]) {
      const body = schema.match(new RegExp(`model\\s+${model}\\s+\\{([\\s\\S]*?)\\n\\}`))?.[1];
      expect(body).toMatch(/version\s+Int\s+@default\(0\)/);
    }
    expect(schema).toMatch(/idempotencyKey\s+String\s+@unique/);
    expect(migration).toContain('CHECK ("version" >= 0)');
    expect(initialMigration).toContain('NotificationDelivery_attempt_bounds');
  });
});

describe.runIf(Boolean(prisma))("notification PostgreSQL persistence", () => {
  it("enforces routine uniqueness across retry keys, preserves owner isolation, and rejects stale state/version CAS", async () => {
    const firstOwner = crypto.randomUUID();
    const otherOwner = crypto.randomUUID();
    const localDate = new Date("2028-02-29T00:00:00.000Z");
    const dueAt = new Date("2028-02-29T01:30:00.000Z");
    const routineKey = `${firstOwner}:2028-02-29`;
    try {
      await prisma!.user.createMany({ data: [{ id: firstOwner, email: `notification-${firstOwner}@example.test` }, { id: otherOwner, email: `notification-${otherOwner}@example.test` }] });
      await prisma!.notification.create({ data: { userId: firstOwner, type: "MORNING", effectiveLocalDate: localDate, dueAt, idempotencyKey: `notification:${firstOwner}:one`, isRoutine: true, routineKey, payload: {} } });
      await expect(prisma!.notification.create({ data: { userId: firstOwner, type: "EVENING", effectiveLocalDate: localDate, dueAt, idempotencyKey: `notification:${firstOwner}:two`, isRoutine: true, routineKey, payload: {} } })).rejects.toThrow();
      const other = await prisma!.notification.create({ data: { userId: otherOwner, type: "MORNING", effectiveLocalDate: localDate, dueAt, idempotencyKey: `notification:${otherOwner}:one`, isRoutine: true, routineKey: `${otherOwner}:2028-02-29`, payload: {} } });
      expect(other.userId).toBe(otherOwner);
      const updated = await prisma!.notification.updateMany({ where: { userId: firstOwner, state: "UNSCHEDULED", version: 0 }, data: { state: "SCHEDULED", version: { increment: 1 } } });
      expect(updated.count).toBe(1);
      const stale = await prisma!.notification.updateMany({ where: { userId: firstOwner, state: "UNSCHEDULED", version: 0 }, data: { state: "SCHEDULED", version: { increment: 1 } } });
      expect(stale.count).toBe(0);
    } finally {
      await prisma!.$transaction([prisma!.user.deleteMany({ where: { id: { in: [firstOwner, otherOwner] } } })]);
    }
  });
});
