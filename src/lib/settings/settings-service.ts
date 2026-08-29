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
}

export interface ProtectedSavingsVisibilityCommand {
  readonly settings: { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly protectedSavingsHidden: boolean; readonly nextVersion: number };
  readonly audit: { readonly userId: string; readonly entityType: "UserSettings"; readonly entityId: string; readonly action: string; readonly data: { readonly protectedSavingsHidden: boolean } };
  readonly outbox: { readonly userId: string; readonly type: string; readonly aggregateType: "UserSettings"; readonly aggregateId: string; readonly idempotencyKey: string; readonly payload: { readonly protectedSavingsHidden: boolean } };
}

function serialize(row: { id: string; version: number; monthlyIncome: { toFixed: (digits: number) => string }; safetyBuffer: { toFixed: (digits: number) => string }; emergencyThreshold: { toFixed: (digits: number) => string }; emergencyMode: SettingsViewModel["emergencyMode"]; protectedSavingsHidden: boolean; cooldownRules: unknown }): SettingsViewModel {
  return Object.freeze({
    id: row.id,
    version: row.version,
    monthlyIncome: row.monthlyIncome.toFixed(2),
    safetyBuffer: row.safetyBuffer.toFixed(2),
    emergencyThreshold: row.emergencyThreshold.toFixed(2),
    emergencyMode: row.emergencyMode,
    protectedSavingsHidden: row.protectedSavingsHidden,
    cooldownRules: row.cooldownRules,
  });
}

export function createSettingsService() {
  const prisma = getPrisma();
  return {
    async findForOwner(userId: string): Promise<SettingsViewModel | null> {
      const row = await prisma.userSettings.findUnique({ where: { userId } });
      return row === null ? null : serialize(row);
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
  };
}
