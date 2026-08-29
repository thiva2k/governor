import { describe, expect, it } from "vitest";

import { parseImpulseCooldownPolicy } from "../../../src/lib/domain/impulse";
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

    expect(command.impulse.state).toBe("DECISION");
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
    expect(command.impulse.state).toBe("PENDING");
    expect(command.impulse.decisionExpiresAt).toBe("2026-08-29T11:00:00.000Z");

    const decision = createImpulseWriteCommand({
      action: "due_reached",
      impulse: {
        id: command.impulse.id,
        userId: owner,
        categoryId: category,
        state: command.impulse.state,
        amount: command.impulse.amount,
        version: command.impulse.version,
        extensionCount: command.impulse.extensionCount,
      },
      dueAt: command.impulse.dueAt,
      now: "2026-08-29T11:00:00.000Z",
      idempotencyKey: "impulse-route-decision",
    }, { ownerId: owner, policy, categoryIds: [category] });

    expect(decision.impulse.operation).toBe("PATCH");
    expect(decision.impulse.state).toBe("DECISION");
    expect(decision.outbox.type).toBe("impulse.state_changed");

    expect(() => createImpulseWriteCommand({
      action: "due_reached",
      impulse: decision.impulse,
      dueAt: command.impulse.dueAt,
      now: "2026-08-29T10:00:00.000Z",
      idempotencyKey: "impulse-route-early",
    }, { ownerId: owner, policy, categoryIds: [category] })).toThrow("stale");
  });

  it("emits a clean check-in command without shameful duplication semantics", () => {
    const checkin = createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111113",
      followedPlan: false,
      reason: "TRANSPORT",
      idempotencyKey: "route-checkin-1",
      now: "2026-08-29T14:00:00.000Z",
      notes: "   trimmed note   ",
    }, {
      userId: owner,
      zone: "Asia/Colombo",
      openingWallTime: "19:00",
      closingLocalDate: "2026-08-29",
    }, { effectiveDates: [] });

    expect(checkin.command.followedPlan).toBe(false);
    expect(checkin.command.notes).toBe("trimmed note");
    expect(checkin.audit.data.effectiveLocalDate).toBe("2026-08-29");
    expect(checkin.outbox.aggregateType).toBe("FinancialCheckin");
  });
});
