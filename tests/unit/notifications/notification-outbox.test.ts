import { describe, expect, it } from "vitest";

import {
  createNotificationIntent,
  transitionDelivery,
  transitionNotification,
  transitionOutbox,
} from "../../../src/lib/domain/notification";
import { createNotificationWriteCommand } from "../../../src/lib/app/notifications/notification-service";
import { createDispatchCompletion, createDispatchPlan, createTransportRequest } from "../../../src/lib/app/notifications/outbox-dispatcher";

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

class NonJsonPayload {
  safeToSpend = "8420.00";
}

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
    expect(createNotificationWriteCommand({ ...baseIntent, type: "BUDGET_WARNING", payload: { threshold: "85.00" }, snapshot: { ownerId: ids.owner, routineIntentExists: true } })).toMatchObject({ notification: { isRoutine: false, routineKey: null, isCritical: true } });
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
      { ...baseIntent, payload: { safeToSpend: new Date() } },
      { ...baseIntent, payload: new NonJsonPayload() },
      { ...baseIntent, payload: { safeToSpend: "8420.00", vapidPrivateKey: "must-never-enter-a-dto" } },
      { ...baseIntent, payload: { text: "You should feel ashamed" } },
    ]) expect(() => createNotificationIntent(invalid)).toThrow();
  });

  it("accepts only the validated payload fields for each product type", () => {
    const payloads = {
      PAYDAY: { paydayAmount: "80000.00" },
      MORNING: { safeToSpend: "8420.00" },
      EVENING: { safeToSpend: "8420.00" },
      BUDGET_WARNING: { threshold: "85.00" },
      IMPULSE_COMPLETE: { impulseId: "66666666-6666-4666-8666-666666666666" },
      SAVINGS_MILESTONE: { milestoneAmount: "20000.00" },
    } as const;
    for (const [type, payload] of Object.entries(payloads)) {
      expect(createNotificationIntent({ ...baseIntent, type, payload })).toMatchObject({ notification: { type, payload } });
    }
    expect(() => createNotificationIntent({ ...baseIntent, type: "BUDGET_WARNING", payload: { safeToSpend: "8420.00" } })).toThrow();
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

  it("parses persisted enums and makes terminal stale callbacks deterministic noops without regression", () => {
    for (const invalid of [
      () => transitionDelivery({ state: "UNKNOWN" as never, event: "sent", version: 0, expectedVersion: 0, attempt: 0, maxAttempts: 3 }),
      () => transitionOutbox({ state: "PENDING", event: "UNKNOWN" as never, version: 0, expectedVersion: 0 }),
      () => transitionNotification({ state: "SCHEDULED", event: "UNKNOWN" as never, version: 0, expectedVersion: 0 }),
    ]) expect(invalid).toThrow();
    for (const state of ["SENT", "STALE", "DEAD_LETTER"] as const) {
      expect(transitionDelivery({ state, event: "stale", version: 5, expectedVersion: 5, attempt: 3, maxAttempts: 3 })).toEqual({ operation: "NOOP", reason: "terminal_delivery" });
    }
    for (const state of ["DISPATCHED", "STALE", "DEAD_LETTER"] as const) {
      expect(transitionOutbox({ state, event: "stale", version: 5, expectedVersion: 5 })).toEqual({ operation: "NOOP", reason: "terminal_outbox" });
    }
    expect(transitionDelivery({ state: "FAILED", event: "stale", version: 5, expectedVersion: 5, attempt: 1, maxAttempts: 3 })).toEqual({ operation: "NOOP", reason: "retry_managed_delivery" });
    expect(transitionOutbox({ state: "FAILED", event: "stale", version: 5, expectedVersion: 5 })).toEqual({ operation: "NOOP", reason: "retry_managed_outbox" });
  });

  it("claims first, then permits a transport request only from the separately trusted post-claim snapshot", () => {
    const input = {
      userId: ids.owner,
      callback: { idempotencyKey: baseIntent.idempotencyKey, expectedNotificationState: "SCHEDULED", expectedNotificationVersion: 1 },
      notification: { id: ids.notification, userId: ids.owner, state: "SCHEDULED", version: 1, type: "MORNING", effectiveLocalDate: "2028-02-29", payload: { safeToSpend: "8420.00" } },
      delivery: { id: ids.delivery, notificationId: ids.notification, state: "PENDING", version: 0, attempt: 0, maxAttempts: 3 },
      outbox: { id: ids.outbox, userId: ids.owner, aggregateId: ids.notification, state: "PENDING", version: 0, idempotencyKey: baseIntent.idempotencyKey },
    };
    expect(createDispatchPlan(input)).toEqual({ operation: "CLAIM", claim: { id: ids.outbox, expectedState: "PENDING", nextState: "PROCESSING", expectedVersion: 0, nextVersion: 1 } });
    expect(JSON.stringify(createDispatchPlan(input))).not.toMatch(/request|auth|p256dh|endpoint/i);
    expect(() => createTransportRequest(input)).toThrow("processing");
    const claimed = { ...input, outbox: { ...input.outbox, state: "PROCESSING", version: 1 } };
    expect(createTransportRequest(claimed)).toMatchObject({ notificationId: ids.notification, deliveryId: ids.delivery, type: "MORNING" });
    expect(createDispatchCompletion({ ...claimed, delivery: { ...claimed.delivery, attempt: 1 }, request: { idempotencyKey: baseIntent.idempotencyKey }, expectedOutboxVersion: 1, expectedDeliveryVersion: 0 })).toMatchObject({ outbox: { nextState: "DISPATCHED", nextVersion: 2 }, delivery: { nextState: "SENT", nextVersion: 1 } });
    expect(createDispatchPlan({ ...input, notification: { ...input.notification, version: 2 } })).toMatchObject({ operation: "STALE", notification: null, delivery: { nextState: "STALE" }, outbox: { nextState: "STALE" } });
    expect(createDispatchPlan({ ...input, outbox: { ...input.outbox, state: "DISPATCHED", version: 2 } })).toEqual({ operation: "NOOP", reason: "already_dispatched" });
    expect(() => createDispatchPlan({ ...input, userId: ids.other })).toThrow("owner");
  });

  it("rejects forged completion snapshots and never advances delivery attempts beyond their retry policy", () => {
    const input = {
      userId: ids.owner,
      callback: { idempotencyKey: baseIntent.idempotencyKey, expectedNotificationState: "SCHEDULED", expectedNotificationVersion: 1 },
      notification: { id: ids.notification, userId: ids.owner, state: "SCHEDULED", version: 1, type: "MORNING", effectiveLocalDate: "2028-02-29", payload: { safeToSpend: "8420.00" } },
      delivery: { id: ids.delivery, notificationId: ids.notification, state: "PENDING", version: 0, attempt: 0, maxAttempts: 3 },
      outbox: { id: ids.outbox, userId: ids.owner, aggregateId: ids.notification, state: "PROCESSING", version: 1, idempotencyKey: baseIntent.idempotencyKey },
      request: { idempotencyKey: baseIntent.idempotencyKey },
      expectedOutboxVersion: 1,
      expectedDeliveryVersion: 0,
    };
    for (const forged of [
      { ...input, userId: ids.other },
      { ...input, outbox: { ...input.outbox, aggregateId: ids.other } },
      { ...input, delivery: { ...input.delivery, notificationId: ids.other } },
      { ...input, request: { idempotencyKey: "notification:forged" } },
    ]) expect(() => createDispatchCompletion(forged)).toThrow();
    expect(() => createDispatchCompletion({ ...input, delivery: { ...input.delivery, attempt: 3, maxAttempts: 3 } })).toThrow("attempt");
  });
});
