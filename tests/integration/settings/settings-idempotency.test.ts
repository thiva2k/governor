import { PrismaPg } from "@prisma/adapter-pg";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createProtectedSavingsVisibilityCommand } from "../../../src/lib/app/savings-goals/savings-goal-state-machine";
import { PrismaClient } from "../../../src/generated/prisma/client";
import { createSettingsService } from "../../../src/lib/settings/settings-service";

const databaseUrl = process.env.DATABASE_URL;
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("Task 16 settings idempotency", () => {
  it("treats an exact visibility or full-settings retry as a no-op and rejects changed reuse before stale CAS", async () => {
    const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
    const suffix = crypto.randomUUID();
    const visibilityIdempotencyKey = `task16-visibility-retry-${suffix}`;
    const settingsIdempotencyKey = `task16-settings-retry-${suffix}`;
    const user = await prisma.user.create({ data: { email: `task16-settings-${suffix}@example.test` } });
    const settings = await prisma.userSettings.create({ data: { userId: user.id, cooldownRules: [] } });
    const service = createSettingsService(prisma);
    try {
      const visibility = createProtectedSavingsVisibilityCommand({ userId: user.id, idempotencyKey: visibilityIdempotencyKey, expectedVersion: 0, settings: { id: settings.id, userId: user.id, protectedSavingsHidden: true, version: 0 }, visibility: "VISIBLE" });
      await service.applyVisibility(visibility);
      await expect(service.applyVisibility(visibility)).resolves.toBeUndefined();
      await expect(service.applyVisibility(createProtectedSavingsVisibilityCommand({ userId: user.id, idempotencyKey: visibilityIdempotencyKey, expectedVersion: 1, settings: { id: settings.id, userId: user.id, protectedSavingsHidden: false, version: 1 }, visibility: "HIDDEN" }))).rejects.toThrow("idempotency");

      const save = { userId: user.id, expectedVersion: 1, monthlyIncome: "80000.00", monthlySavingsTarget: "20000.00", safetyBuffer: "1000.00", emergencyThreshold: "5000.00", cooldownRules: [{ threshold: "0.00", hours: 24 }], notificationPreferences: { dailySummary: true, weeklyReview: false, budgetInterventions: true }, budgets: [], idempotencyKey: settingsIdempotencyKey };
      await service.save(save);
      await expect(service.save(save)).resolves.toBeUndefined();
      await expect(service.save({ ...save, monthlyIncome: "81000.00" })).rejects.toThrow("idempotency");
      await expect(service.save({ ...save, monthlySavingsTarget: "21000.00" })).rejects.toThrow("idempotency");

      expect(await prisma.userSettings.findUniqueOrThrow({ where: { id: settings.id }, select: { version: true, protectedSavingsHidden: true, monthlyIncome: true } })).toMatchObject({ version: 2, protectedSavingsHidden: false, monthlyIncome: expect.objectContaining({}) });
      expect(await prisma.auditLog.count({ where: { userId: user.id } })).toBe(2);
      expect(await prisma.outboxEvent.count({ where: { userId: user.id } })).toBe(2);
    } finally {
      await prisma.auditLog.deleteMany({ where: { userId: user.id } });
      await prisma.outboxEvent.deleteMany({ where: { userId: user.id } });
      await prisma.userSettings.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  });
});
