import { describe, expect, it } from "vitest";

import { activateEmergencyMode, evaluateEmergencyPolicy } from "../../../../src/lib/app/emergency/emergency-policy";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  settings: "33333333-3333-4333-8333-333333333333",
} as const;

const settings = { id: ids.settings, userId: ids.owner, emergencyThreshold: "100.00", emergencyMode: "OFF" as const, version: 3 };

describe("emergency policy", () => {
  it("does not resolve at equality and exposes recommendations for every effective state, including ON noops", () => {
    const equalWarn = evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "equal-warn", settings: { ...settings, emergencyMode: "WARN", version: 4 }, availableBuffer: "100.00" });
    expect(equalWarn).toMatchObject({ operation: "NOOP", settings: { state: "WARN" }, recommendations: [] });
    const onNoop = evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "on-noop", settings: { ...settings, emergencyMode: "ON", version: 5 }, availableBuffer: "99.99" });
    expect(onNoop).toMatchObject({ operation: "NOOP", settings: { state: "ON" }, recommendations: ["Bills", "Transport", "Food", "Emergency reserve"] });
    expect(evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "above", settings: { ...settings, emergencyMode: "ON", version: 5 }, availableBuffer: "100.01" }).settings).toMatchObject({ nextState: "RESOLVED" });
  });
  it("applies exact threshold semantics, versioned WARN/ON/RESOLVED CAS, deterministic noops, and full audit/outbox descriptors", () => {
    const warn = evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "emergency:warn:3", settings, availableBuffer: "99.99" });
    expect(warn).toMatchObject({
      operation: "TRANSITION", settings: { id: ids.settings, userId: ids.owner, expectedState: "OFF", nextState: "WARN", expectedVersion: 3, nextVersion: 4 },
      audit: { userId: ids.owner, entityType: "UserSettings", entityId: ids.settings, action: "emergency.warned" },
      outbox: { userId: ids.owner, type: "emergency.warned", aggregateType: "UserSettings", aggregateId: ids.settings, idempotencyKey: "emergency:warn:3", idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: "emergency:warn:3" } },
    });
    expect(evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "equal", settings, availableBuffer: "100.00" })).toMatchObject({ operation: "NOOP", settings: { id: ids.settings, userId: ids.owner, expectedVersion: 3, nextVersion: 3, state: "OFF" }, recommendations: [], audit: null, outbox: null });
    expect(evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "negative", settings, availableBuffer: "-0.01" }).settings.nextState).toBe("WARN");
    expect(evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "recover", settings: { ...settings, emergencyMode: "ON", version: 4 }, availableBuffer: "100.01" }).settings).toMatchObject({ expectedState: "ON", nextState: "RESOLVED", expectedVersion: 4, nextVersion: 5 });
    expect(evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "retry", settings: { ...settings, emergencyMode: "WARN", version: 4 }, availableBuffer: "99.99" })).toMatchObject({ operation: "NOOP", settings: { id: ids.settings, userId: ids.owner, expectedVersion: 4, nextVersion: 4, state: "WARN" }, recommendations: [], audit: null, outbox: null });
  });

  it("allows explicit activation only from WARN and isolates ON recommendations to essential choices without financial mutation", () => {
    const on = activateEmergencyMode({ userId: ids.owner, idempotencyKey: "emergency:on:4", settings: { ...settings, emergencyMode: "WARN", version: 4 }, expectedVersion: 4 });
    expect(on).toMatchObject({ operation: "TRANSITION", settings: { expectedState: "WARN", nextState: "ON", expectedVersion: 4, nextVersion: 5 }, recommendations: ["Bills", "Transport", "Food", "Emergency reserve"], audit: { action: "emergency.activated" }, outbox: { type: "emergency.activated" } });
    expect(JSON.stringify(on)).not.toMatch(/budget|transaction|safeToSpend/i);
    expect(() => activateEmergencyMode({ userId: ids.owner, idempotencyKey: "off", settings, expectedVersion: 3 })).toThrow("WARN");
    expect(() => activateEmergencyMode({ userId: ids.owner, idempotencyKey: "stale", settings: { ...settings, emergencyMode: "WARN", version: 4 }, expectedVersion: 3 })).toThrow("stale");
    expect(() => activateEmergencyMode({ userId: ids.otherOwner, idempotencyKey: "owner", settings: { ...settings, emergencyMode: "WARN", version: 4 }, expectedVersion: 4 })).toThrow("owner");
  });

  it("rejects terminal/invalid same-state events and malformed money or settings fields", () => {
    expect(() => evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "resolved", settings: { ...settings, emergencyMode: "RESOLVED", version: 5 }, availableBuffer: "-1.00", event: "activate" })).toThrow("not allowed");
    expect(() => evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "negative-threshold", settings: { ...settings, emergencyThreshold: "-0.01" }, availableBuffer: "0.00" })).toThrow("non-negative");
    expect(() => evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "bad-buffer", settings, availableBuffer: "1e2" })).toThrow();
    expect(() => evaluateEmergencyPolicy({ userId: ids.owner, idempotencyKey: "bad-mode", settings: { ...settings, emergencyMode: "MAYBE" }, availableBuffer: "0.00" })).toThrow();
  });
});
