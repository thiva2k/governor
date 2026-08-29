import "server-only";

import { getPrisma } from "../prisma";

export interface SettingsViewModel {
  readonly id: string;
  readonly version: number;
  readonly monthlyIncome: string;
  readonly safetyBuffer: string;
  readonly emergencyThreshold: string;
  readonly emergencyMode: "OFF" | "WARN" | "ON" | "RESOLVED";
  readonly protectedSavingsHidden: boolean;
  readonly cooldownRules: unknown;
  readonly notificationPreferences: unknown;
}

export interface SettingsBudgetDefault {
  readonly id: string;
  readonly name: string;
  readonly limitAmount: string;
  readonly version: number;
}

export interface FullSettingsSaveRequest {
  readonly userId: string;
  readonly expectedVersion: number;
  readonly monthlyIncome: string;
  readonly safetyBuffer: string;
  readonly emergencyThreshold: string;
  readonly cooldownRules: unknown;
  readonly notificationPreferences: unknown;
  readonly budgets: readonly { readonly id: string; readonly limitAmount: string; readonly expectedVersion: number }[];
  readonly idempotencyKey: string;
}

export interface ProtectedSavingsVisibilityCommand {
  readonly settings: { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly protectedSavingsHidden: boolean; readonly nextVersion: number };
  readonly audit: { readonly userId: string; readonly entityType: "UserSettings"; readonly entityId: string; readonly action: string; readonly data: { readonly protectedSavingsHidden: boolean } };
  readonly outbox: { readonly userId: string; readonly type: string; readonly aggregateType: "UserSettings"; readonly aggregateId: string; readonly idempotencyKey: string; readonly payload: { readonly protectedSavingsHidden: boolean } };
}

function serialize(row: { id: string; version: number; monthlyIncome: { toFixed: (digits: number) => string }; safetyBuffer: { toFixed: (digits: number) => string }; emergencyThreshold: { toFixed: (digits: number) => string }; emergencyMode: SettingsViewModel["emergencyMode"]; protectedSavingsHidden: boolean; cooldownRules: unknown; notificationPreferences: unknown }): SettingsViewModel {
  return Object.freeze({
    id: row.id,
    version: row.version,
    monthlyIncome: row.monthlyIncome.toFixed(2),
    safetyBuffer: row.safetyBuffer.toFixed(2),
    emergencyThreshold: row.emergencyThreshold.toFixed(2),
    emergencyMode: row.emergencyMode,
    protectedSavingsHidden: row.protectedSavingsHidden,
    cooldownRules: row.cooldownRules,
    notificationPreferences: row.notificationPreferences,
  });
}

export function createSettingsService() {
  const prisma = getPrisma();
  return {
    async findForOwner(userId: string): Promise<SettingsViewModel | null> {
      const row = await prisma.userSettings.findUnique({ where: { userId } });
      return row === null ? null : serialize(row);
    },
    async listBudgetDefaults(userId: string): Promise<readonly SettingsBudgetDefault[]> {
      const rows = await prisma.budget.findMany({ where: { userId, isArchived: false }, select: { id: true, name: true, limitAmount: true, version: true }, orderBy: { name: "asc" } });
      return Object.freeze(rows.map((row) => Object.freeze({ id: row.id, name: row.name, limitAmount: row.limitAmount.toFixed(2), version: row.version })));
    },
    async applyVisibility(command: ProtectedSavingsVisibilityCommand): Promise<void> {
      await prisma.$transaction(async (tx) => {
        const update = await tx.userSettings.updateMany({
          where: { id: command.settings.id, userId: command.settings.userId, version: command.settings.expectedVersion },
          data: { protectedSavingsHidden: command.settings.protectedSavingsHidden, version: command.settings.nextVersion },
        });
        if (update.count !== 1) throw new RangeError("Settings version is stale");
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, idempotencyKey: command.outbox.idempotencyKey, payload: command.outbox.payload } });
      });
    },
    async save(request: FullSettingsSaveRequest): Promise<void> {
      await prisma.$transaction(async (tx) => {
        const update = await tx.userSettings.updateMany({
          where: { userId: request.userId, version: request.expectedVersion },
          data: { monthlyIncome: request.monthlyIncome, safetyBuffer: request.safetyBuffer, emergencyThreshold: request.emergencyThreshold, cooldownRules: request.cooldownRules as never, notificationPreferences: request.notificationPreferences as never, version: { increment: 1 } },
        });
        if (update.count !== 1) throw new RangeError("Settings version is stale");
        for (const budget of request.budgets) {
          const updated = await tx.budget.updateMany({ where: { id: budget.id, userId: request.userId, version: budget.expectedVersion }, data: { limitAmount: budget.limitAmount, version: { increment: 1 } } });
          if (updated.count !== 1) throw new RangeError("Budget version is stale");
        }
        const settings = await tx.userSettings.findUniqueOrThrow({ where: { userId: request.userId }, select: { id: true } });
        await tx.auditLog.create({ data: { userId: request.userId, entityType: "UserSettings", entityId: settings.id, action: "settings.updated", data: { expectedVersion: request.expectedVersion, budgetCount: request.budgets.length } } });
        await tx.outboxEvent.create({ data: { userId: request.userId, type: "settings.updated", aggregateType: "UserSettings", aggregateId: settings.id, idempotencyKey: `settings:${request.idempotencyKey}`, payload: { budgetIds: request.budgets.map((budget) => budget.id) } } });
      });
    },
  };
}
