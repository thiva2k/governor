import { z } from "zod";

import { Instant, LocalDate } from "./time";

export const notificationTypes = ["PAYDAY", "MORNING", "EVENING", "BUDGET_WARNING", "IMPULSE_COMPLETE", "SAVINGS_MILESTONE"] as const;
export type NotificationType = (typeof notificationTypes)[number];
export type NotificationState = "UNSCHEDULED" | "SCHEDULED" | "ENQUEUED" | "SENT" | "STALE" | "FAILED" | "CANCELLED";
export type NotificationDeliveryState = "PENDING" | "SENT" | "STALE" | "FAILED" | "DEAD_LETTER";
export type OutboxState = "PENDING" | "PROCESSING" | "DISPATCHED" | "STALE" | "FAILED" | "DEAD_LETTER";
export const notificationStates = ["UNSCHEDULED", "SCHEDULED", "ENQUEUED", "SENT", "STALE", "FAILED", "CANCELLED"] as const;
export const deliveryStates = ["PENDING", "SENT", "STALE", "FAILED", "DEAD_LETTER"] as const;
export const outboxStates = ["PENDING", "PROCESSING", "DISPATCHED", "STALE", "FAILED", "DEAD_LETTER"] as const;

const id = z.string().uuid();
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const version = z.number().int().nonnegative();
const intentBase = {
  userId: id,
  notificationId: id,
  effectiveLocalDate: z.string(),
  dueAt: z.string(),
  idempotencyKey: key,
};
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const intentSchema = z.discriminatedUnion("type", [
  z.object({ ...intentBase, type: z.literal("PAYDAY"), payload: z.object({ paydayAmount: money }).strict() }).strict(),
  z.object({ ...intentBase, type: z.literal("MORNING"), payload: z.object({ safeToSpend: money }).strict() }).strict(),
  z.object({ ...intentBase, type: z.literal("EVENING"), payload: z.object({ safeToSpend: money }).strict() }).strict(),
  z.object({ ...intentBase, type: z.literal("BUDGET_WARNING"), payload: z.object({ threshold: money }).strict() }).strict(),
  z.object({ ...intentBase, type: z.literal("IMPULSE_COMPLETE"), payload: z.object({ impulseId: id }).strict() }).strict(),
  z.object({ ...intentBase, type: z.literal("SAVINGS_MILESTONE"), payload: z.object({ milestoneAmount: money }).strict() }).strict(),
]);

const routineTypes = new Set<NotificationType>(["MORNING", "EVENING"]);
const criticalTypes = new Set<NotificationType>(["BUDGET_WARNING", "IMPULSE_COMPLETE", "SAVINGS_MILESTONE"]);
export type NotificationPayload = z.infer<typeof intentSchema>["payload"];

export function parseNotificationPayload(type: NotificationType, payload: unknown): NotificationPayload {
  assertJsonPayload(payload);
  return intentSchema.parse({ userId: "00000000-0000-4000-8000-000000000000", notificationId: "00000000-0000-4000-8000-000000000000", type, effectiveLocalDate: "2028-02-29", dueAt: "2028-02-29T00:00:00.000Z", idempotencyKey: "notification:payload", payload }).payload;
}

export function createNotificationIntent(input: unknown) {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new TypeError("Notification intent must be a plain object");
  assertJsonPayload((input as Record<string, unknown>).payload);
  const command = intentSchema.parse(input);
  const dueAt = Instant.parse(command.dueAt).toString();
  const effectiveLocalDate = LocalDate.parse(command.effectiveLocalDate).toString();
  const isRoutine = routineTypes.has(command.type);
  const isCritical = criticalTypes.has(command.type);
  const payload = Object.freeze(command.payload);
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
  const command = z.object({ state: z.enum(notificationStates), event: z.enum(["schedule", "enqueue", "send", "stale", "fail", "cancel"]), version, expectedVersion: version }).strict().parse(input);
  assertVersion(command.version, command.expectedVersion);
  const transitions: Partial<Record<NotificationState, Partial<Record<typeof input.event, NotificationState>>>> = { UNSCHEDULED: { schedule: "SCHEDULED", stale: "STALE", cancel: "CANCELLED" }, SCHEDULED: { enqueue: "ENQUEUED", stale: "STALE", fail: "FAILED", cancel: "CANCELLED" }, ENQUEUED: { send: "SENT", stale: "STALE", fail: "FAILED", cancel: "CANCELLED" } };
  const next = transitions[command.state]?.[command.event];
  if (!next) throw new RangeError(`Notification transition ${command.event} is not allowed from ${command.state}`);
  return Object.freeze({ state: next, version: command.version + 1 });
}

export function transitionDelivery(input: { state: NotificationDeliveryState; event: "sent" | "stale" | "failed" | "retry" | "dead_letter"; version: number; expectedVersion: number; attempt: number; maxAttempts: number }) {
  const command = z.object({ state: z.enum(deliveryStates), event: z.enum(["sent", "stale", "failed", "retry", "dead_letter"]), version, expectedVersion: version, attempt: z.number().int().nonnegative(), maxAttempts: z.number().int().positive() }).strict().parse(input);
  if ((["SENT", "STALE", "DEAD_LETTER"] as const).includes(command.state as "SENT" | "STALE" | "DEAD_LETTER") && command.event === "stale") return Object.freeze({ operation: "NOOP" as const, reason: "terminal_delivery" as const });
  if (command.state === "FAILED" && command.event === "stale") return Object.freeze({ operation: "NOOP" as const, reason: "retry_managed_delivery" as const });
  assertVersion(command.version, command.expectedVersion);
  if (command.attempt > command.maxAttempts) throw new RangeError("Delivery attempt bounds are invalid");
  if (command.event === "retry") {
    if (command.state !== "FAILED") throw new RangeError(`Delivery transition ${command.event} is not allowed from ${command.state}`);
    if (command.attempt >= command.maxAttempts) throw new RangeError("Delivery retry attempts are exhausted");
    return Object.freeze({ state: "PENDING" as const, version: command.version + 1, attempt: command.attempt });
  }
  if (command.event === "dead_letter") {
    if (command.state !== "FAILED") throw new RangeError(`Delivery transition ${command.event} is not allowed from ${command.state}`);
    if (command.attempt < command.maxAttempts) throw new RangeError("Delivery cannot dead-letter before attempts are exhausted");
    return Object.freeze({ state: "DEAD_LETTER" as const, version: command.version + 1, attempt: command.attempt, operationalMarker: `Notification delivery failed after ${command.maxAttempts} attempts.` });
  }
  if (command.state !== "PENDING") throw new RangeError(`Delivery transition ${command.event} is not allowed from ${command.state}`);
  const next = command.event === "sent" ? "SENT" : command.event === "stale" ? "STALE" : "FAILED";
  return Object.freeze({ state: next, version: command.version + 1, attempt: command.attempt + 1 });
}

export function transitionOutbox(input: { state: OutboxState; event: "claim" | "dispatch" | "stale" | "fail" | "dead_letter"; version: number; expectedVersion: number }) {
  const command = z.object({ state: z.enum(outboxStates), event: z.enum(["claim", "dispatch", "stale", "fail", "dead_letter"]), version, expectedVersion: version }).strict().parse(input);
  if ((["DISPATCHED", "STALE", "DEAD_LETTER"] as const).includes(command.state as "DISPATCHED" | "STALE" | "DEAD_LETTER") && command.event === "stale") return Object.freeze({ operation: "NOOP" as const, reason: "terminal_outbox" as const });
  if (command.state === "FAILED" && command.event === "stale") return Object.freeze({ operation: "NOOP" as const, reason: "retry_managed_outbox" as const });
  assertVersion(command.version, command.expectedVersion);
  const transitions: Partial<Record<OutboxState, Partial<Record<typeof input.event, OutboxState>>>> = { PENDING: { claim: "PROCESSING", stale: "STALE", fail: "FAILED" }, PROCESSING: { dispatch: "DISPATCHED", stale: "STALE", fail: "FAILED" }, FAILED: { dead_letter: "DEAD_LETTER" } };
  const next = transitions[command.state]?.[command.event];
  if (!next) throw new RangeError(`Outbox transition ${command.event} is not allowed from ${command.state}`);
  return Object.freeze({ state: next, version: command.version + 1 });
}

function assertVersion(actual: number, expected: number): void {
  if (!Number.isInteger(actual) || actual < 0 || !Number.isInteger(expected) || expected < 0) throw new TypeError("Version must be a non-negative integer");
  if (actual !== expected) throw new RangeError("Notification version is stale");
}

function assertJsonPayload(value: unknown, depth = 0): void {
  if (depth > 4) throw new RangeError("Notification payload exceeds its safe depth");
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Notification payload must be JSON-safe");
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 20) throw new RangeError("Notification payload exceeds its safe bound");
    value.forEach((item) => assertJsonPayload(item, depth + 1));
    return;
  }
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) throw new TypeError("Notification payload must use plain JSON objects");
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 20 || JSON.stringify(value).length > 4096) throw new RangeError("Notification payload exceeds its safe bound");
  for (const [name, item] of entries) {
    if (/password|token|secret|account.?number|p256dh|auth|endpoint|vapid|private.?key/i.test(name)) throw new RangeError("Notification payload contains credential material");
    assertJsonPayload(item, depth + 1);
  }
}
