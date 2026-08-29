import { describe, expect, it } from "vitest";

import {
  createNotificationIntent,
  transitionDelivery,
  transitionNotification,
  transitionOutbox,
} from "../../../src/lib/domain/notification";
import { createNotificationWriteCommand } from "../../../src/lib/app/notifications/notification-service";
import { createDispatchPlan } from "../../../src/lib/app/notifications/outbox-dispatcher";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  other: "22222222-2222-4222-8222-222222222222",
  notification: "33333333-3333-4333-8333-333333333333",
  delivery: "44444444-4444-4444-8444-444444444444",
  outbox: "55555555-5555-4555-8555-555555555555",
} as const;

const baseIntent = {
  userId: ids.owner,
  notificationId: ids.notification,
  type: "MORNING",
  effectiveLocalDate: "2028-02-29",
  dueAt: "2028-02-29T01:30:00.000Z",
  idempotencyKey: "notification:morning:2028-02-29",
  payload: { safeToSpend: "8420.00" },
};

describe("notification intent and outbox contracts", () => {
  it("creates deterministic schema-executable notification, audit, and outbox records from an owner-scoped routine snapshot", () => {
    const command = createNotificationWriteCommand({ ...baseIntent, snapshot: { ownerId: ids.owner, routineIntentExists: false } });
    expect(command).toMatchObject({
      notification: { id: ids.notification, userId: ids.owner, type: "MORNING", state: "UNSCHEDULED", dueAt: baseIntent.dueAt, effectiveLocalDate: "2028-02-29", version: 0, isRoutine: true, isCritical: false, routineKey: `${ids.owner}:2028-02-29`, idempotencyKey: baseIntent.idempotencyKey },
      audit: { userId: ids.owner, entityType: "Notification", entityId: ids.notification, action: "notification.created" },
      outbox: { userId: ids.owner, aggregateType: "Notification", aggregateId: ids.notification, state: "PENDING", expectedState: "UNSCHEDULED", version: 0, idempotencyKey: baseIntent.idempotencyKey },
    });
    expect(command).toEqual(createNotificationWriteCommand({ ...baseIntent, snapshot: { ownerId: ids.owner, routineIntentExists: false } }));
    expect(createNotificationWriteCommand({ ...baseIntent, snapshot: { ownerId: ids.owner, routineIntentExists: true } })).toEqual({ operation: "NOOP", reason: "routine_limit" });
    expect(createNotificationWriteCommand({ ...baseIntent, type: "BUDGET_WARNING", snapshot: { ownerId: ids.owner, routineIntentExists: true } })).toMatchObject({ notification: { isRoutine: false, routineKey: null, isCritical: true } });
  });

  it("validates all untrusted intent fields and permits only fixed factual product copy", () => {
    expect(createNotificationIntent(baseIntent).notification.payload).toEqual({ safeToSpend: "8420.00" });
    for (const invalid of [
      { ...baseIntent, userId: "owner" },
      { ...baseIntent, type: "SHAME" },
      { ...baseIntent, dueAt: "2028-02-29" },
      { ...baseIntent, effectiveLocalDate: "2028-02-30" },
      { ...baseIntent, idempotencyKey: "bad key" },
      { ...baseIntent, payload: { password: "nope" } },
      { ...baseIntent, payload: { endpoint: "token" } },
      { ...baseIntent, payload: { accountNumber: "1234567890" } },
      { ...baseIntent, payload: { unsafe: Number.NaN } },
      { ...baseIntent, payload: { text: "You should feel ashamed" } },
    ]) expect(() => createNotificationIntent(invalid)).toThrow();
  });

  it("enforces every notification lifecycle transition, terminal guards, and expected version CAS", () => {
    for (const [state, event, next] of [["UNSCHEDULED", "schedule", "SCHEDULED"], ["SCHEDULED", "enqueue", "ENQUEUED"], ["ENQUEUED", "send", "SENT"], ["SCHEDULED", "stale", "STALE"], ["ENQUEUED", "fail", "FAILED"], ["UNSCHEDULED", "cancel", "CANCELLED"]] as const) {
      expect(transitionNotification({ state, event, version: 2, expectedVersion: 2 })).toEqual({ state: next, version: 3 });
    }
    for (const terminal of ["SENT", "STALE", "FAILED", "CANCELLED"] as const) expect(() => transitionNotification({ state: terminal, event: "cancel", version: 2, expectedVersion: 2 })).toThrow("not allowed");
    expect(() => transitionNotification({ state: "SCHEDULED", event: "enqueue", version: 2, expectedVersion: 1 })).toThrow("stale");
  });

  it("uses owner/state/version CAS for delivery retry, dead-letter, and outbox claim state machines", () => {
    expect(transitionDelivery({ state: "PENDING", event: "sent", version: 1, expectedVersion: 1, attempt: 0, maxAttempts: 3 })).toEqual({ state: "SENT", version: 2, attempt: 1 });
    expect(transitionDelivery({ state: "PENDING", event: "failed", version: 1, expectedVersion: 1, attempt: 0, maxAttempts: 3 })).toEqual({ state: "FAILED", version: 2, attempt: 1 });
    expect(transitionDelivery({ state: "FAILED", event: "retry", version: 2, expectedVersion: 2, attempt: 1, maxAttempts: 3 })).toEqual({ state: "PENDING", version: 3, attempt: 1 });
    expect(transitionDelivery({ state: "FAILED", event: "dead_letter", version: 4, expectedVersion: 4, attempt: 3, maxAttempts: 3 })).toEqual({ state: "DEAD_LETTER", version: 5, attempt: 3, operationalMarker: "Notification delivery failed after 3 attempts." });
    expect(() => transitionDelivery({ state: "FAILED", event: "retry", version: 4, expectedVersion: 4, attempt: 3, maxAttempts: 3 })).toThrow("exhausted");
    expect(() => transitionDelivery({ state: "DEAD_LETTER", event: "retry", version: 5, expectedVersion: 5, attempt: 3, maxAttempts: 3 })).toThrow("not allowed");
    expect(transitionOutbox({ state: "PENDING", event: "claim", version: 0, expectedVersion: 0 })).toEqual({ state: "PROCESSING", version: 1 });
    expect(transitionOutbox({ state: "PROCESSING", event: "dispatch", version: 1, expectedVersion: 1 })).toEqual({ state: "DISPATCHED", version: 2 });
    expect(transitionOutbox({ state: "PROCESSING", event: "stale", version: 1, expectedVersion: 1 })).toEqual({ state: "STALE", version: 2 });
    expect(() => transitionOutbox({ state: "DISPATCHED", event: "claim", version: 2, expectedVersion: 2 })).toThrow("not allowed");
  });

  it("only emits a transport-neutral request after an atomic claim and makes stale and replay callbacks safe noops", () => {
    const input = {
      userId: ids.owner,
      callback: { idempotencyKey: baseIntent.idempotencyKey, expectedNotificationState: "SCHEDULED", expectedNotificationVersion: 1 },
      notification: { id: ids.notification, userId: ids.owner, state: "SCHEDULED", version: 1, type: "MORNING", effectiveLocalDate: "2028-02-29", payload: { safeToSpend: "8420.00" } },
      delivery: { id: ids.delivery, notificationId: ids.notification, state: "PENDING", version: 0, attempt: 0, maxAttempts: 3 },
      outbox: { id: ids.outbox, userId: ids.owner, aggregateId: ids.notification, state: "PENDING", version: 0, idempotencyKey: baseIntent.idempotencyKey },
    };
    expect(createDispatchPlan(input)).toMatchObject({ operation: "DISPATCH", claim: { expectedState: "PENDING", nextState: "PROCESSING", expectedVersion: 0, nextVersion: 1 }, request: { notificationId: ids.notification, deliveryId: ids.delivery, type: "MORNING" } });
    expect(JSON.stringify(createDispatchPlan(input))).not.toMatch(/auth|p256dh|endpoint/i);
    expect(createDispatchPlan({ ...input, notification: { ...input.notification, version: 2 } })).toMatchObject({ operation: "STALE", notification: null, delivery: { nextState: "STALE" }, outbox: { nextState: "STALE" } });
    expect(createDispatchPlan({ ...input, outbox: { ...input.outbox, state: "DISPATCHED", version: 2 } })).toEqual({ operation: "NOOP", reason: "already_dispatched" });
    expect(() => createDispatchPlan({ ...input, userId: ids.other })).toThrow("owner");
  });
});
