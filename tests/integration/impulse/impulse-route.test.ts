import { describe, expect, it } from "vitest";

import { DEFAULT_IMPULSE_COOLDOWN_RULES, parseImpulseCooldownPolicy } from "../../../src/lib/domain/impulse";
import { createDailyCheckinCommand } from "../../../src/lib/checkin/checkin-service";
import { createImpulseWriteCommand } from "../../../src/lib/app/impulse/impulse-service";

const owner = "11111111-1111-4111-8111-111111111111";
const category = "11111111-1111-4111-8111-111111111112";

const trusted = {
  userId: owner,
  categoryIds: [category],
  version: 1,
  cooldownRules: [
    { minAmount: "0.00", maxAmount: "2000.00", waitMinutes: 30, maxExtensions: 1, optional: true },
    { minAmount: "2000.00", maxAmount: "5000.00", waitMinutes: 120, maxExtensions: 0, optional: false },
    { minAmount: "5000.00", maxAmount: "15000.00", waitMinutes: 1440, maxExtensions: 0, optional: false },
    { minAmount: "15000.01", maxAmount: null, waitMinutes: 4320, maxExtensions: 0, optional: false },
  ],
};

describe("impulse route contract", () => {
  it("parses the canonical editable seed policy and safely accepts legacy settings", () => {
    expect(parseImpulseCooldownPolicy({ ownerId: owner, version: 1, cooldownRules: DEFAULT_IMPULSE_COOLDOWN_RULES }).tiers).toHaveLength(4);
    expect(parseImpulseCooldownPolicy({ ownerId: owner, version: 1, cooldownRules: [
      { maximum: "2000.00", durationMinutes: 30 },
      { minimum: "2000.00", maximum: "5000.00", durationMinutes: 120 },
      { minimum: "5000.00", maximum: "15000.00", durationMinutes: 1440 },
      { minimum: "15000.01", durationMinutes: 4320 },
    ] }).tiers.map((tier) => tier.waitMinutes)).toEqual([30, 120, 1440, 4320]);
  });

  it("requires a conscious choice before bypassing an optional cooldown", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: owner, ...trusted });

    expect(() => createImpulseWriteCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-bbbbbbbbbbbb",
      item: "Small snack",
      reason: "Impulse decision",
      categoryId: category,
      amount: "100.00",
      now: "2026-08-29T09:00:00.000Z",
      idempotencyKey: "impulse-route-optional-missing",
    }, { ownerId: owner, policy, categoryIds: [category] })).toThrow("optional");

    const command = createImpulseWriteCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-cccccccccccc",
      item: "Small snack",
      reason: "Impulse decision",
      categoryId: category,
      amount: "100.00",
      skipOptionalCooldown: true,
      now: "2026-08-29T09:00:00.000Z",
      idempotencyKey: "impulse-route-optional-skip",
    }, { ownerId: owner, policy, categoryIds: [category] });

    expect(command.impulse.operation).toBe("CREATE");
    if (command.impulse.operation !== "CREATE") throw new Error("create command must emit a create descriptor");
    expect(command.impulse.state).toBe("DECISION");
    expect(command.impulse.decisionExpiresAt).toBe("2026-08-30T09:00:00.000Z");
    expect(command.scheduledDecisionTimeout).toMatchObject({ operation: "CREATE", type: "impulse.decision_timeout", dueAt: "2026-08-30T09:00:00.000Z", expectedState: "DECISION", expectedVersion: 0 });
  });

  it("keeps intent as an independent persisted command field", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: owner, ...trusted });
    const command = createImpulseWriteCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-999999999999",
      item: "Night market",
      reason: "I want to compare prices first",
      intent: "WANT",
      categoryId: category,
      amount: "3000.00",
      now: "2026-08-29T09:00:00.000Z",
      idempotencyKey: "impulse-route-intent",
    }, { ownerId: owner, policy, categoryIds: [category] });

    expect(command.impulse).toMatchObject({ intent: "WANT", categoryId: category });
  });

  it("builds create + decision transition commands and preserves idempotent callback semantics", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: owner, ...trusted });
    const command = createImpulseWriteCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-aaaaaaaaaaaa",
      item: "Night market",
      reason: "Impulse decision",
      categoryId: category,
      amount: "3000.00",
      now: "2026-08-29T09:00:00.000Z",
      idempotencyKey: "impulse-route-create",
    }, { ownerId: owner, policy, categoryIds: [category] });

    expect(command.impulse.operation).toBe("CREATE");
    if (command.impulse.operation !== "CREATE") throw new Error("create command must emit a create descriptor");
    expect(command.impulse.state).toBe("PENDING");
    expect(command.impulse.decisionExpiresAt).toBe("2026-08-29T11:00:00.000Z");

    const decision = createImpulseWriteCommand({
      action: "due_reached",
      id: command.impulse.id,
      expectedState: "PENDING",
      expectedVersion: 0,
      idempotencyKey: "impulse-route-decision",
    }, { ownerId: owner, policy, categoryIds: [category], now: "2026-08-29T11:00:00.000Z", impulse: command.impulse });

    expect(decision.impulse).toMatchObject({ id: command.impulse.id, userId: owner, expectedState: "PENDING", expectedVersion: 0, nextState: "DECISION", nextVersion: 1 });
    expect(decision.outbox.type).toBe("impulse.state_changed");
    expect(decision.scheduledNotification).toBeUndefined();
    expect(decision.decisionReady).toMatchObject({ expectedState: "DECISION", expectedVersion: 1 });
    expect(decision.scheduledDecisionTimeout).toMatchObject({ operation: "CREATE", type: "impulse.decision_timeout", dueAt: "2026-08-30T11:00:00.000Z", expectedState: "DECISION", expectedVersion: 1 });

    expect(() => createImpulseWriteCommand({
      action: "due_reached",
      id: command.impulse.id,
      expectedState: "PENDING",
      expectedVersion: 0,
      idempotencyKey: "impulse-route-early",
    }, { ownerId: owner, policy, categoryIds: [category], now: "2026-08-29T10:00:00.000Z", impulse: command.impulse })).toThrow("stale");
  });

  it("schedules a decision timeout at the policy deadline after an extended cooldown", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: owner, ...trusted });
    const extended = createImpulseWriteCommand({
      action: "due_reached",
      id: "11111111-1111-4111-8111-eeeeeeeeeeee",
      expectedState: "EXTENDED",
      expectedVersion: 7,
      idempotencyKey: "impulse-route-extended-decision",
    }, {
      ownerId: owner,
      policy,
      categoryIds: [category],
      now: "2026-08-29T15:00:00.000Z",
      impulse: {
        id: "11111111-1111-4111-8111-eeeeeeeeeeee",
        userId: owner,
        categoryId: category,
        state: "EXTENDED",
        amount: "3000.00",
        version: 7,
        extensionCount: 1,
        dueAt: "2026-08-29T15:00:00.000Z",
      },
    });

    expect(extended.impulse).toMatchObject({ nextState: "DECISION", nextVersion: 8, patch: { decisionExpiresAt: "2026-08-30T15:00:00.000Z" } });
    expect(extended.scheduledDecisionTimeout).toMatchObject({ operation: "CREATE", type: "impulse.decision_timeout", dueAt: "2026-08-30T15:00:00.000Z", expectedState: "DECISION", expectedVersion: 8 });
  });

  it("rejects an extension when the trusted policy limit has already been used", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: owner, ...trusted });

    expect(() => createImpulseWriteCommand({
      action: "extend_wait",
      id: "11111111-1111-4111-8111-eeeeeeeeeeef",
      expectedState: "DECISION",
      expectedVersion: 2,
      idempotencyKey: "impulse-route-extension-limit",
    }, {
      ownerId: owner,
      policy,
      categoryIds: [category],
      now: "2026-08-29T15:00:00.000Z",
      impulse: {
        id: "11111111-1111-4111-8111-eeeeeeeeeeef",
        userId: owner,
        categoryId: category,
        state: "DECISION",
        amount: "100.00",
        version: 2,
        extensionCount: 1,
        dueAt: "2026-08-29T15:00:00.000Z",
      },
    })).toThrow("extension limit");
  });

  it("uses request CAS expectations and emits no future callback for terminal decisions", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: owner, ...trusted });
    const impulse = {
      id: "11111111-1111-4111-8111-dddddddddddd",
      userId: owner,
      categoryId: category,
      state: "DECISION" as const,
      amount: "3000.00",
      version: 4,
      extensionCount: 0,
      dueAt: "2026-08-29T11:00:00.000Z",
      decisionExpiresAt: "2026-08-30T11:00:00.000Z",
    };

    expect(() => createImpulseWriteCommand({
      action: "buy",
      id: impulse.id,
      expectedState: "PENDING",
      expectedVersion: 4,
      idempotencyKey: "impulse-route-stale-state",
    }, { ownerId: owner, policy, categoryIds: [category], now: "2026-08-29T12:00:00.000Z", impulse })).toThrow("stale");

    const bought = createImpulseWriteCommand({
      action: "buy",
      id: impulse.id,
      expectedState: "DECISION",
      expectedVersion: 4,
      idempotencyKey: "impulse-route-buy",
    }, { ownerId: owner, policy, categoryIds: [category], now: "2026-08-29T12:00:00.000Z", impulse });

    expect(bought.impulse).toMatchObject({ operation: "CAS", expectedState: "DECISION", expectedVersion: 4, nextState: "BOUGHT", nextVersion: 5, patch: { state: "BOUGHT", version: 5, decidedAt: "2026-08-29T12:00:00.000Z" } });
    expect(bought.scheduledNotification).toBeUndefined();
    expect(bought.decisionReady).toBeUndefined();
    expect(bought.scheduledDecisionTimeout).toBeUndefined();
  });

  it("emits a clean check-in command without shameful duplication semantics", () => {
    const checkin = createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111113",
      followedPlan: false,
      reason: "TRANSPORT",
      idempotencyKey: "route-checkin-1",
      notes: "   trimmed note   ",
    }, {
      userId: owner,
      zone: "Asia/Colombo",
      openingWallTime: "19:00",
      closingLocalDate: "2026-08-29",
    }, { effectiveDates: [] }, { now: "2026-08-29T14:00:00.000Z" });

    expect(checkin.command.followedPlan).toBe(false);
    expect(checkin.command.notes).toBe("trimmed note");
    expect(checkin.audit.data.effectiveLocalDate).toBe("2026-08-29");
    expect(checkin.outbox.aggregateType).toBe("FinancialCheckin");
  });
});
