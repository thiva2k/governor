import { z } from "zod";

import { deliveryStates, notificationStates, notificationTypes, outboxStates } from "../../domain/notification";

const id = z.string().uuid();
const version = z.number().int().nonnegative();
const inputSchema = z.object({
  userId: id,
  callback: z.object({ idempotencyKey: z.string().min(1).max(200), expectedNotificationState: z.enum(notificationStates), expectedNotificationVersion: version }).strict(),
  notification: z.object({ id, userId: id, state: z.enum(notificationStates), version, type: z.enum(notificationTypes), effectiveLocalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), payload: z.record(z.string(), z.unknown()) }).strict(),
  delivery: z.object({ id, notificationId: id, state: z.enum(deliveryStates), version, attempt: z.number().int().nonnegative(), maxAttempts: z.number().int().positive() }).strict(),
  outbox: z.object({ id, userId: id, aggregateId: id, state: z.enum(outboxStates), version, idempotencyKey: z.string().min(1).max(200) }).strict(),
}).strict();

type DispatchSnapshot = z.infer<typeof inputSchema>;

function parse(input: unknown) {
  const command = inputSchema.parse(input);
  assertRelationships(command);
  return command;
}

function assertRelationships(command: DispatchSnapshot): void {
  if (command.userId !== command.notification.userId || command.userId !== command.outbox.userId || command.outbox.aggregateId !== command.notification.id || command.delivery.notificationId !== command.notification.id) throw new RangeError("Notification dispatcher owner or aggregate does not match");
  if (command.outbox.idempotencyKey !== command.callback.idempotencyKey) throw new RangeError("Notification callback idempotency key does not match");
}

export function createDispatchPlan(input: unknown) {
  const command = parse(input);
  if (command.outbox.state === "DISPATCHED") return Object.freeze({ operation: "NOOP" as const, reason: "already_dispatched" as const });
  if (command.outbox.state === "STALE" || command.outbox.state === "DEAD_LETTER") return Object.freeze({ operation: "NOOP" as const, reason: "terminal_outbox" as const });
  if (command.outbox.state === "FAILED") return Object.freeze({ operation: "NOOP" as const, reason: "retry_managed_outbox" as const });
  const stale = command.notification.state !== command.callback.expectedNotificationState || command.notification.version !== command.callback.expectedNotificationVersion;
  if (stale) return Object.freeze({ operation: "STALE" as const, notification: null, delivery: isTerminalDelivery(command.delivery.state) ? null : { id: command.delivery.id, expectedState: command.delivery.state, nextState: "STALE", expectedVersion: command.delivery.version, nextVersion: command.delivery.version + 1 }, outbox: { id: command.outbox.id, expectedState: command.outbox.state, nextState: "STALE", expectedVersion: command.outbox.version, nextVersion: command.outbox.version + 1 } });
  if (command.outbox.state !== "PENDING" || command.delivery.state !== "PENDING") throw new RangeError("Notification dispatcher requires pending claimed work");
  return Object.freeze({ operation: "CLAIM" as const, claim: { id: command.outbox.id, expectedState: "PENDING" as const, nextState: "PROCESSING" as const, expectedVersion: command.outbox.version, nextVersion: command.outbox.version + 1 } });
}

export function createTransportRequest(input: unknown) {
  const command = parse(input);
  if (command.outbox.state !== "PROCESSING") throw new RangeError("Transport request requires a trusted processing outbox snapshot");
  if (command.delivery.state !== "PENDING") throw new RangeError("Transport request requires a pending delivery snapshot");
  if (command.notification.state !== command.callback.expectedNotificationState || command.notification.version !== command.callback.expectedNotificationVersion) throw new RangeError("Transport request notification snapshot is stale");
  return Object.freeze({ notificationId: command.notification.id, deliveryId: command.delivery.id, type: command.notification.type, effectiveLocalDate: command.notification.effectiveLocalDate, payload: command.notification.payload, idempotencyKey: command.callback.idempotencyKey, expectedOutboxVersion: command.outbox.version, expectedDeliveryVersion: command.delivery.version });
}

export function createDispatchCompletion(input: unknown) {
  const command = inputSchema.extend({ request: z.object({ idempotencyKey: z.string().min(1).max(200) }).strict(), expectedOutboxVersion: version, expectedDeliveryVersion: version }).strict().parse(input);
  assertRelationships(command);
  if (command.request.idempotencyKey !== command.callback.idempotencyKey) throw new RangeError("Dispatch completion request idempotency key does not match callback");
  if (command.outbox.state !== "PROCESSING" || command.delivery.state !== "PENDING") throw new RangeError("Dispatch completion requires processing outbox and pending delivery");
  if (command.notification.state !== command.callback.expectedNotificationState || command.notification.version !== command.callback.expectedNotificationVersion) throw new RangeError("Dispatch completion notification snapshot is stale");
  if (command.outbox.version !== command.expectedOutboxVersion || command.delivery.version !== command.expectedDeliveryVersion) throw new RangeError("Dispatch completion snapshot is stale");
  if (command.delivery.attempt >= command.delivery.maxAttempts) throw new RangeError("Dispatch completion exceeds delivery attempt limit");
  return Object.freeze({ outbox: { id: command.outbox.id, expectedState: "PROCESSING" as const, nextState: "DISPATCHED" as const, expectedVersion: command.outbox.version, nextVersion: command.outbox.version + 1 }, delivery: { id: command.delivery.id, expectedState: "PENDING" as const, nextState: "SENT" as const, expectedVersion: command.delivery.version, nextVersion: command.delivery.version + 1, nextAttempt: command.delivery.attempt + 1 } });
}

function isTerminalDelivery(state: DispatchSnapshot["delivery"]["state"]): boolean {
  return state === "SENT" || state === "STALE" || state === "DEAD_LETTER" || state === "FAILED";
}
