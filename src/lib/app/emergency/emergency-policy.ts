import { z } from "zod";

import { MoneyValue } from "../../domain/money";

const id = z.string().uuid();
const version = z.number().int().nonnegative();
const money = z.string().regex(/^-?(?:0|[1-9]\d*)\.\d{2}$/);
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const mode = z.enum(["OFF", "WARN", "ON", "RESOLVED"]);
const settingsSchema = z.object({ id, userId: id, emergencyThreshold: money, emergencyMode: mode, version }).strict();

const recommendations = ["Bills", "Transport", "Food", "Emergency reserve"] as const;

type EmergencyPolicyResult = {
  readonly operation: "TRANSITION" | "NOOP";
  readonly settings: { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly nextVersion: number; readonly state?: z.infer<typeof mode>; readonly nextState?: z.infer<typeof mode> };
  readonly audit: object | null;
  readonly outbox: object | null;
  readonly recommendations?: readonly string[];
};

function assertSettingsOwner(userId: string, settings: { userId: string; version: number }, expectedVersion?: number): void {
  if (userId !== settings.userId) throw new RangeError("Cross-owner UserSettings access is not allowed");
  if (expectedVersion !== undefined && settings.version !== expectedVersion) throw new RangeError("UserSettings version is stale");
}

function change(userId: string, settings: z.infer<typeof settingsSchema>, nextState: z.infer<typeof mode>, idempotencyKey: string, action: string, includeRecommendations = false) {
  const payload = Object.freeze({ previousState: settings.emergencyMode, nextState, expectedVersion: settings.version, nextVersion: settings.version + 1 });
  return Object.freeze({
    operation: "TRANSITION" as const,
    settings: { aggregate: "user_settings" as const, id: settings.id, userId, expectedState: settings.emergencyMode, nextState, expectedVersion: settings.version, nextVersion: settings.version + 1 },
    recommendations: Object.freeze(nextState === "ON" || includeRecommendations ? recommendations : []),
    audit: { userId, entityType: "UserSettings" as const, entityId: settings.id, action, data: payload },
    outbox: { userId, type: action, aggregateType: "UserSettings" as const, aggregateId: settings.id, state: "PENDING" as const, expectedState: settings.emergencyMode, version: 0, idempotencyKey, effectiveLocalDate: null, dueAt: null, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: idempotencyKey } },
  });
}

function noop(userId: string, settings: z.infer<typeof settingsSchema>) {
  return Object.freeze({ operation: "NOOP" as const, settings: { id: settings.id, userId, expectedVersion: settings.version, nextVersion: settings.version, state: settings.emergencyMode }, recommendations: Object.freeze(settings.emergencyMode === "ON" ? recommendations : []), audit: null, outbox: null });
}

export function evaluateEmergencyPolicy(input: unknown): EmergencyPolicyResult {
  const command = z.object({ userId: id, idempotencyKey: key, settings: settingsSchema, availableBuffer: money, event: z.enum(["activate"]).optional() }).strict().parse(input);
  assertSettingsOwner(command.userId, command.settings);
  const threshold = MoneyValue.parse(command.settings.emergencyThreshold);
  const buffer = MoneyValue.parse(command.availableBuffer);
  if (threshold.raw.startsWith("-")) throw new RangeError("Emergency threshold must be non-negative");
  if (command.event !== undefined) throw new RangeError("Emergency event is not allowed during evaluation");
  const below = buffer.subtract(threshold).raw.startsWith("-");
  if (below && (command.settings.emergencyMode === "OFF" || command.settings.emergencyMode === "RESOLVED")) return change(command.userId, command.settings, "WARN", command.idempotencyKey, "emergency.warned");
  const above = !buffer.subtract(threshold).raw.startsWith("-") && buffer.raw !== threshold.raw;
  if (above && (command.settings.emergencyMode === "WARN" || command.settings.emergencyMode === "ON")) return change(command.userId, command.settings, "RESOLVED", command.idempotencyKey, "emergency.resolved");
  return noop(command.userId, command.settings);
}

export function activateEmergencyMode(input: unknown): EmergencyPolicyResult {
  const command = z.object({ userId: id, idempotencyKey: key, settings: settingsSchema, expectedVersion: version }).strict().parse(input);
  assertSettingsOwner(command.userId, command.settings, command.expectedVersion);
  if (command.settings.emergencyMode !== "WARN") throw new RangeError("Emergency activation is allowed only from WARN");
  return change(command.userId, command.settings, "ON", command.idempotencyKey, "emergency.activated", true);
}
