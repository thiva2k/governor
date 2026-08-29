import { z } from "zod";

const id = z.string().uuid();
const version = z.number().int().nonnegative();
const inputSchema = z.object({
  userId: id,
  callback: z.object({ idempotencyKey: z.string().min(1).max(200), expectedNotificationState: z.string(), expectedNotificationVersion: version }).strict(),
  notification: z.object({ id, userId: id, state: z.string(), version, type: z.string(), effectiveLocalDate: z.string(), payload: z.record(z.string(), z.unknown()) }).strict(),
  delivery: z.object({ id, notificationId: id, state: z.string(), version, attempt: z.number().int().nonnegative(), maxAttempts: z.number().int().positive() }).strict(),
  outbox: z.object({ id, userId: id, aggregateId: id, state: z.string(), version, idempotencyKey: z.string().min(1).max(200) }).strict(),
}).strict();

export function createDispatchPlan(input: unknown) {
  const command = inputSchema.parse(input);
  if (command.userId !== command.notification.userId || command.userId !== command.outbox.userId || command.outbox.aggregateId !== command.notification.id || command.delivery.notificationId !== command.notification.id) throw new RangeError("Notification dispatcher owner or aggregate does not match");
  if (command.outbox.state === "DISPATCHED") return Object.freeze({ operation: "NOOP" as const, reason: "already_dispatched" as const });
  if (command.outbox.idempotencyKey !== command.callback.idempotencyKey) throw new RangeError("Notification callback idempotency key does not match");
  const stale = command.notification.state !== command.callback.expectedNotificationState || command.notification.version !== command.callback.expectedNotificationVersion;
  if (stale) return Object.freeze({ operation: "STALE" as const, notification: null, delivery: { id: command.delivery.id, expectedState: command.delivery.state, nextState: "STALE", expectedVersion: command.delivery.version, nextVersion: command.delivery.version + 1 }, outbox: { id: command.outbox.id, expectedState: command.outbox.state, nextState: "STALE", expectedVersion: command.outbox.version, nextVersion: command.outbox.version + 1 } });
  if (command.outbox.state !== "PENDING" || command.delivery.state !== "PENDING") throw new RangeError("Notification dispatcher requires pending claimed work");
  return Object.freeze({ operation: "DISPATCH" as const, claim: { id: command.outbox.id, expectedState: "PENDING" as const, nextState: "PROCESSING" as const, expectedVersion: command.outbox.version, nextVersion: command.outbox.version + 1 }, request: { notificationId: command.notification.id, deliveryId: command.delivery.id, type: command.notification.type, effectiveLocalDate: command.notification.effectiveLocalDate, payload: command.notification.payload } });
}
