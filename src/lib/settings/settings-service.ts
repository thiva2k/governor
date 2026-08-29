import "server-only";

import { createHash } from "node:crypto";

import { createProtectedSavingsVisibilityCommand } from "../app/savings-goals/savings-goal-state-machine";
import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";

export interface SettingsViewModel {
  readonly id: string;
  readonly version: number;
  readonly monthlyIncome: string;
  readonly monthlySavingsTarget: string;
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
  readonly monthlySavingsTarget: string;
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

export interface ProtectedSavingsVisibilityRequest {
  readonly userId: string;
  readonly settingsId: string;
  readonly expectedVersion: number;
  readonly visibility: "HIDDEN" | "VISIBLE";
  readonly idempotencyKey: string;
}

function serialize(row: { id: string; version: number; monthlyIncome: { toFixed: (digits: number) => string }; monthlySavingsTarget: { toFixed: (digits: number) => string }; safetyBuffer: { toFixed: (digits: number) => string }; emergencyThreshold: { toFixed: (digits: number) => string }; emergencyMode: SettingsViewModel["emergencyMode"]; protectedSavingsHidden: boolean; cooldownRules: unknown; notificationPreferences?: unknown }): SettingsViewModel {
  return Object.freeze({
    id: row.id,
    version: row.version,
    monthlyIncome: row.monthlyIncome.toFixed(2),
    monthlySavingsTarget: row.monthlySavingsTarget.toFixed(2),
    safetyBuffer: row.safetyBuffer.toFixed(2),
    emergencyThreshold: row.emergencyThreshold.toFixed(2),
    emergencyMode: row.emergencyMode,
    protectedSavingsHidden: row.protectedSavingsHidden,
    cooldownRules: row.cooldownRules,
    notificationPreferences: row.notificationPreferences ?? {},
  });
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    return `{${Object.keys(source).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(source[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

function outboxFingerprint(payload: unknown): string | null {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return null;
  const value = (payload as Record<string, unknown>).fingerprint;
  return typeof value === "string" ? value : null;
}

function assertIdempotency(existing: { readonly userId: string | null; readonly payload: unknown } | null, userId: string, requestFingerprint: string): boolean {
  if (existing === null) return false;
  if (existing.userId === userId && outboxFingerprint(existing.payload) === requestFingerprint) return true;
  throw new RangeError("Settings idempotency key is already used for a different request");
}

function visibilityFingerprint(userId: string, settingsId: string, expectedVersion: number, protectedSavingsHidden: boolean): string {
  return fingerprint({ userId, settingsId, expectedVersion, protectedSavingsHidden });
}

async function preflightVisibilityIdempotency(transaction: Prisma.TransactionClient, idempotencyKey: string, userId: string, requestFingerprint: string): Promise<boolean> {
  const existing = await transaction.outboxEvent.findUnique({ where: { idempotencyKey }, select: { userId: true, payload: true } });
  return assertIdempotency(existing, userId, requestFingerprint);
}

async function persistVisibility(transaction: Prisma.TransactionClient, command: ProtectedSavingsVisibilityCommand, requestFingerprint: string): Promise<void> {
  const update = await transaction.userSettings.updateMany({
    where: { id: command.settings.id, userId: command.settings.userId, version: command.settings.expectedVersion },
    data: { protectedSavingsHidden: command.settings.protectedSavingsHidden, version: command.settings.nextVersion },
  });
  if (update.count !== 1) {
    const settled = await preflightVisibilityIdempotency(transaction, command.outbox.idempotencyKey, command.settings.userId, requestFingerprint);
    if (settled) return;
    throw new RangeError("Settings version is stale");
  }
  await transaction.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
  await transaction.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, idempotencyKey: command.outbox.idempotencyKey, payload: { ...command.outbox.payload, fingerprint: requestFingerprint } } });
}

export function createSettingsService(prisma: PrismaClient = getPrisma()) {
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
      const requestFingerprint = visibilityFingerprint(command.settings.userId, command.settings.id, command.settings.expectedVersion, command.settings.protectedSavingsHidden);
      await prisma.$transaction(async (tx) => {
        if (await preflightVisibilityIdempotency(tx, command.outbox.idempotencyKey, command.settings.userId, requestFingerprint)) return;
        await persistVisibility(tx, command, requestFingerprint);
      });
    },
    async applyVisibilityRequest(request: ProtectedSavingsVisibilityRequest): Promise<void> {
      const protectedSavingsHidden = request.visibility === "HIDDEN";
      const requestFingerprint = visibilityFingerprint(request.userId, request.settingsId, request.expectedVersion, protectedSavingsHidden);
      await prisma.$transaction(async (tx) => {
        if (await preflightVisibilityIdempotency(tx, request.idempotencyKey, request.userId, requestFingerprint)) return;
        const settings = await tx.userSettings.findUnique({ where: { userId: request.userId }, select: { id: true, userId: true, protectedSavingsHidden: true, version: true } });
        if (settings === null) throw new RangeError("Settings are unavailable");
        if (settings.id !== request.settingsId) throw new RangeError("Settings identity is stale");
        const command = createProtectedSavingsVisibilityCommand({
          userId: request.userId,
          idempotencyKey: request.idempotencyKey,
          expectedVersion: request.expectedVersion,
          settings,
          visibility: request.visibility,
        });
        await persistVisibility(tx, command, requestFingerprint);
      });
    },
    async save(request: FullSettingsSaveRequest): Promise<void> {
      const requestFingerprint = fingerprint({
        userId: request.userId,
        expectedVersion: request.expectedVersion,
        monthlyIncome: request.monthlyIncome,
        monthlySavingsTarget: request.monthlySavingsTarget,
        safetyBuffer: request.safetyBuffer,
        emergencyThreshold: request.emergencyThreshold,
        cooldownRules: request.cooldownRules,
        notificationPreferences: request.notificationPreferences,
        budgets: [...request.budgets].map((budget) => ({ id: budget.id, limitAmount: budget.limitAmount, expectedVersion: budget.expectedVersion })).sort((left, right) => left.id.localeCompare(right.id)),
      });
      await prisma.$transaction(async (tx) => {
        const outboxKey = `settings:${request.idempotencyKey}`;
        const existing = await tx.outboxEvent.findUnique({ where: { idempotencyKey: outboxKey }, select: { userId: true, payload: true } });
        if (assertIdempotency(existing, request.userId, requestFingerprint)) return;
        const update = await tx.userSettings.updateMany({
          where: { userId: request.userId, version: request.expectedVersion },
          data: { monthlyIncome: request.monthlyIncome, monthlySavingsTarget: request.monthlySavingsTarget, safetyBuffer: request.safetyBuffer, emergencyThreshold: request.emergencyThreshold, cooldownRules: request.cooldownRules as never, notificationPreferences: request.notificationPreferences as never, version: { increment: 1 } },
        });
        if (update.count !== 1) {
          const settled = await tx.outboxEvent.findUnique({ where: { idempotencyKey: outboxKey }, select: { userId: true, payload: true } });
          if (assertIdempotency(settled, request.userId, requestFingerprint)) return;
          throw new RangeError("Settings version is stale");
        }
        for (const budget of request.budgets) {
          const updated = await tx.budget.updateMany({ where: { id: budget.id, userId: request.userId, version: budget.expectedVersion }, data: { limitAmount: budget.limitAmount, version: { increment: 1 } } });
          if (updated.count !== 1) throw new RangeError("Budget version is stale");
        }
        const settings = await tx.userSettings.findUniqueOrThrow({ where: { userId: request.userId }, select: { id: true } });
        await tx.auditLog.create({ data: { userId: request.userId, entityType: "UserSettings", entityId: settings.id, action: "settings.updated", data: { expectedVersion: request.expectedVersion, budgetCount: request.budgets.length } } });
        await tx.outboxEvent.create({ data: { userId: request.userId, type: "settings.updated", aggregateType: "UserSettings", aggregateId: settings.id, idempotencyKey: outboxKey, payload: { budgetIds: request.budgets.map((budget) => budget.id), fingerprint: requestFingerprint } } });
      });
    },
  };
}
