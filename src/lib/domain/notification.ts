import { z } from "zod";

import { Instant, LocalDate } from "./time";

export const notificationTypes = ["PAYDAY", "MORNING", "EVENING", "BUDGET_WARNING", "IMPULSE_COMPLETE", "SAVINGS_MILESTONE"] as const;
export type NotificationType = (typeof notificationTypes)[number];
export type NotificationState = "UNSCHEDULED" | "SCHEDULED" | "ENQUEUED" | "SENT" | "STALE" | "FAILED" | "CANCELLED";
export type NotificationDeliveryState = "PENDING" | "SENT" | "STALE" | "FAILED" | "DEAD_LETTER";
export type OutboxState = "PENDING" | "PROCESSING" | "DISPATCHED" | "STALE" | "FAILED" | "DEAD_LETTER";

const id = z.string().uuid();
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const version = z.number().int().nonnegative();
const intentSchema = z.object({
  userId: id,
  notificationId: id,
  type: z.enum(notificationTypes),
  effectiveLocalDate: z.string(),
  dueAt: z.string(),
  idempotencyKey: key,
  payload: z.record(z.string(), z.unknown()),
}).strict();

const routineTypes = new Set<NotificationType>(["MORNING", "EVENING"]);
const criticalTypes = new Set<NotificationType>(["BUDGET_WARNING", "IMPULSE_COMPLETE", "SAVINGS_MILESTONE"]);
const sensitiveKey = /password|token|secret|account.?number|p256dh|auth|endpoint/i;
const copyKey = /text|message|title|body|copy|quote/i;

export function createNotificationIntent(input: unknown) {
  const command = intentSchema.parse(input);
  const dueAt = Instant.parse(command.dueAt).toString();
  const effectiveLocalDate = LocalDate.parse(command.effectiveLocalDate).toString();
  assertSafePayload(command.payload);
  const isRoutine = routineTypes.has(command.type);
  const isCritical = criticalTypes.has(command.type);
  const payload = Object.freeze(structuredClone(command.payload));
  const notification = Object.freeze({
    id: command.notificationId,
    userId: command.userId,
    type: command.type,
    state: "UNSCHEDULED" as const,
    effectiveLocalDate,
    dueAt,
    version: 0,
    idempotencyKey: command.idempotencyKey,
    isRoutine,
    isCritical,
    routineKey: isRoutine ? `${command.userId}:${effectiveLocalDate}` : null,
    payload,
  });
  const audit = Object.freeze({ userId: command.userId, entityType: "Notification" as const, entityId: command.notificationId, action: "notification.created" as const, data: { type: command.type, effectiveLocalDate, dueAt, idempotencyKey: command.idempotencyKey } });
  const outbox = Object.freeze({ userId: command.userId, type: "notification.dispatch" as const, aggregateType: "Notification" as const, aggregateId: command.notificationId, state: "PENDING" as const, expectedState: "UNSCHEDULED", version: 0, idempotencyKey: command.idempotencyKey, effectiveLocalDate, dueAt, payload: { notificationId: command.notificationId, type: command.type, expectedState: "SCHEDULED", expectedVersion: 1 } });
  return Object.freeze({ notification, audit, outbox });
}

export function transitionNotification(input: { state: NotificationState; event: "schedule" | "enqueue" | "send" | "stale" | "fail" | "cancel"; version: number; expectedVersion: number }) {
  assertVersion(input.version, input.expectedVersion);
  const transitions: Partial<Record<NotificationState, Partial<Record<typeof input.event, NotificationState>>>> = { UNSCHEDULED: { schedule: "SCHEDULED", stale: "STALE", cancel: "CANCELLED" }, SCHEDULED: { enqueue: "ENQUEUED", stale: "STALE", fail: "FAILED", cancel: "CANCELLED" }, ENQUEUED: { send: "SENT", stale: "STALE", fail: "FAILED", cancel: "CANCELLED" } };
  const next = transitions[input.state]?.[input.event];
  if (!next) throw new RangeError(`Notification transition ${input.event} is not allowed from ${input.state}`);
  return Object.freeze({ state: next, version: input.version + 1 });
}

export function transitionDelivery(input: { state: NotificationDeliveryState; event: "sent" | "stale" | "failed" | "retry" | "dead_letter"; version: number; expectedVersion: number; attempt: number; maxAttempts: number }) {
  assertVersion(input.version, input.expectedVersion);
  if (!Number.isInteger(input.attempt) || !Number.isInteger(input.maxAttempts) || input.attempt < 0 || input.maxAttempts < 1 || input.attempt > input.maxAttempts) throw new RangeError("Delivery attempt bounds are invalid");
  if (input.event === "retry") {
    if (input.state !== "FAILED") throw new RangeError(`Delivery transition ${input.event} is not allowed from ${input.state}`);
    if (input.attempt >= input.maxAttempts) throw new RangeError("Delivery retry attempts are exhausted");
    return Object.freeze({ state: "PENDING" as const, version: input.version + 1, attempt: input.attempt });
  }
  if (input.event === "dead_letter") {
    if (input.state !== "FAILED") throw new RangeError(`Delivery transition ${input.event} is not allowed from ${input.state}`);
    if (input.attempt < input.maxAttempts) throw new RangeError("Delivery cannot dead-letter before attempts are exhausted");
    return Object.freeze({ state: "DEAD_LETTER" as const, version: input.version + 1, attempt: input.attempt, operationalMarker: `Notification delivery failed after ${input.maxAttempts} attempts.` });
  }
  if (input.state !== "PENDING") throw new RangeError(`Delivery transition ${input.event} is not allowed from ${input.state}`);
  const next = input.event === "sent" ? "SENT" : input.event === "stale" ? "STALE" : "FAILED";
  return Object.freeze({ state: next, version: input.version + 1, attempt: input.attempt + 1 });
}

export function transitionOutbox(input: { state: OutboxState; event: "claim" | "dispatch" | "stale" | "fail" | "dead_letter"; version: number; expectedVersion: number }) {
  assertVersion(input.version, input.expectedVersion);
  const transitions: Partial<Record<OutboxState, Partial<Record<typeof input.event, OutboxState>>>> = { PENDING: { claim: "PROCESSING", stale: "STALE", fail: "FAILED" }, PROCESSING: { dispatch: "DISPATCHED", stale: "STALE", fail: "FAILED" }, FAILED: { dead_letter: "DEAD_LETTER" } };
  const next = transitions[input.state]?.[input.event];
  if (!next) throw new RangeError(`Outbox transition ${input.event} is not allowed from ${input.state}`);
  return Object.freeze({ state: next, version: input.version + 1 });
}

function assertVersion(actual: number, expected: number): void {
  if (!Number.isInteger(actual) || actual < 0 || !Number.isInteger(expected) || expected < 0) throw new TypeError("Version must be a non-negative integer");
  if (actual !== expected) throw new RangeError("Notification version is stale");
}

function assertSafePayload(payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  if (serialized === undefined || serialized.length > 4096) throw new RangeError("Notification payload exceeds its safe bound");
  const visit = (value: unknown, depth: number): void => {
    if (depth > 4 || value === null || typeof value === "string" || typeof value === "boolean") return;
    if (typeof value === "number") { if (!Number.isFinite(value)) throw new TypeError("Notification payload must be JSON-safe"); return; }
    if (Array.isArray(value)) { if (value.length > 20) throw new RangeError("Notification payload exceeds its safe bound"); value.forEach((item) => visit(item, depth + 1)); return; }
    if (typeof value !== "object") throw new TypeError("Notification payload must be JSON-safe");
    for (const [name, item] of Object.entries(value as Record<string, unknown>)) {
      if (sensitiveKey.test(name) || copyKey.test(name) || name.length > 80) throw new RangeError("Notification payload contains a prohibited field");
      visit(item, depth + 1);
    }
  };
  visit(payload, 0);
}
