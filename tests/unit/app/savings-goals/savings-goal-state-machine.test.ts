import { describe, expect, it } from "vitest";

import { evaluateSavingsMilestones } from "../../../../src/lib/domain/savings-goal";
import { createMilestoneReviewCommand, createProtectedSavingsVisibilityCommand } from "../../../../src/lib/app/savings-goals/savings-goal-state-machine";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  goal: "33333333-3333-4333-8333-333333333333",
  first: "44444444-4444-4444-8444-444444444444",
  second: "55555555-5555-4555-8555-555555555555",
  third: "66666666-6666-4666-8666-666666666666",
  settings: "77777777-7777-4777-8777-777777777777",
} as const;

const goal = { id: ids.goal, userId: ids.owner, state: "ACTIVE" as const, version: 6 };
const milestones = [
  { id: ids.first, amount: "100.00", state: "ELIGIBLE" as const, version: 3 },
  { id: ids.second, amount: "250.00", state: "LOCKED" as const, version: 4 },
  { id: ids.third, amount: "500.00", state: "LOCKED" as const, version: 5 },
] as const;

describe("savings-goal milestone state machine", () => {
  it("uses caller-supplied editable ordered milestones and makes only the first unfinished milestone eligible", () => {
    expect(evaluateSavingsMilestones({ currentAmount: "99.99", milestones: [{ ...milestones[0], state: "LOCKED" }, ...milestones.slice(1)] })).toEqual([
      { id: ids.first, state: "ELIGIBLE", version: 4 },
    ]);
    expect(evaluateSavingsMilestones({ currentAmount: "100.00", milestones })).toEqual([
      { id: ids.first, state: "REACHED_PENDING_REVIEW", version: 4 },
    ]);
    expect(() => evaluateSavingsMilestones({ currentAmount: "100.00", milestones: [{ ...milestones[0], amount: "250.00" }, milestones[1], milestones[2]] })).toThrow("duplicate");
    expect(() => evaluateSavingsMilestones({ currentAmount: "100.00", milestones: [milestones[1], milestones[0], milestones[2]] })).toThrow("ordered");
  });

  it("does not auto-unlock or regress a pending or unlocked milestone when balance changes", () => {
    expect(evaluateSavingsMilestones({ currentAmount: "999.99", milestones })).toEqual([{ id: ids.first, state: "REACHED_PENDING_REVIEW", version: 4 }]);
    expect(evaluateSavingsMilestones({ currentAmount: "0.00", milestones: [{ ...milestones[0], state: "REACHED_PENDING_REVIEW" }, ...milestones.slice(1)] })).toEqual([]);
    expect(evaluateSavingsMilestones({ currentAmount: "0.00", milestones: [{ ...milestones[0], state: "UNLOCKED", reviewedAt: "2026-08-29T10:00:00.000Z" }, { ...milestones[1], state: "ELIGIBLE" }, milestones[2]] })).toEqual([]);
  });

  it("manually unlocks the reviewed milestone, atomically exposes the next, and completes the final goal", () => {
    const command = createMilestoneReviewCommand({
      userId: ids.owner,
      idempotencyKey: "review-first",
      reviewedAt: "2026-08-29T10:00:00.000Z",
      currentAmount: "100.00",
      expectedGoalVersion: 6,
      expectedMilestoneVersion: 3,
      expectedNextMilestoneVersion: 4,
      goal,
      milestone: { ...milestones[0], state: "REACHED_PENDING_REVIEW" },
      nextMilestone: milestones[1],
    });
    expect(command).toMatchObject({
      milestones: [
        { id: ids.first, userId: ids.owner, expectedVersion: 3, nextState: "UNLOCKED", nextVersion: 4, reviewedAt: "2026-08-29T10:00:00.000Z" },
        { id: ids.second, userId: ids.owner, expectedVersion: 4, nextState: "ELIGIBLE", nextVersion: 5 },
      ],
      audit: { action: "savings_goal.milestone_reviewed", userId: ids.owner, entityId: ids.goal },
      outbox: { type: "savings_goal.milestone_reviewed", idempotencyKey: "review-first" },
    });

    const final = createMilestoneReviewCommand({
      userId: ids.owner, idempotencyKey: "review-final", reviewedAt: "2026-08-29T10:00:00.000Z", currentAmount: "500.00", expectedGoalVersion: 6, expectedMilestoneVersion: 5,
      goal, milestone: { ...milestones[2], state: "REACHED_PENDING_REVIEW" },
    });
    expect(final.goal).toEqual({ id: ids.goal, userId: ids.owner, expectedVersion: 6, nextState: "COMPLETED", nextVersion: 7 });
  });

  it("rejects manual review before target, wrong lifecycle order, stale snapshots, malformed instants, and owner crossover", () => {
    const input = { userId: ids.owner, idempotencyKey: "review-guards", reviewedAt: "2026-08-29T10:00:00.000Z", currentAmount: "100.00", expectedGoalVersion: 6, expectedMilestoneVersion: 3, expectedNextMilestoneVersion: 4, goal, milestone: { ...milestones[0], state: "REACHED_PENDING_REVIEW" }, nextMilestone: milestones[1] };
    expect(() => createMilestoneReviewCommand({ ...input, currentAmount: "99.99" })).toThrow("target");
    expect(() => createMilestoneReviewCommand({ ...input, milestone: { ...input.milestone, state: "ELIGIBLE" } })).toThrow("not allowed");
    expect(() => createMilestoneReviewCommand({ ...input, goal: { ...goal, userId: ids.otherOwner } })).toThrow("owner");
    expect(() => createMilestoneReviewCommand({ ...input, goal: { ...goal, version: 5 } })).toThrow("stale");
    expect(() => createMilestoneReviewCommand({ ...input, reviewedAt: "2026-08-29T10:00:00+05:30" })).toThrow();
    expect(() => createMilestoneReviewCommand({ ...input, nextMilestone: { ...milestones[1], state: "REACHED_PENDING_REVIEW" } })).toThrow("next");
  });

  it("uses a settings-only versioned CAS for protected visibility without affecting financial inputs", () => {
    const input = { userId: ids.owner, idempotencyKey: "show-savings", expectedVersion: 2, settings: { id: ids.settings, userId: ids.owner, protectedSavingsHidden: true, version: 2 }, visibility: "VISIBLE" as const };
    const command = createProtectedSavingsVisibilityCommand(input);
    expect(command).toEqual({
      settings: { id: ids.settings, userId: ids.owner, expectedVersion: 2, protectedSavingsHidden: false, nextVersion: 3 },
      audit: { action: "settings.protected_savings_visibility_changed", userId: ids.owner, entityId: ids.settings },
      outbox: { type: "settings.protected_savings_visibility_changed", aggregateId: ids.settings, idempotencyKey: "show-savings", idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: "show-savings" } },
    });
    expect(() => createProtectedSavingsVisibilityCommand({ ...input, settings: { ...input.settings, version: 1 } })).toThrow("stale");
    expect(() => createProtectedSavingsVisibilityCommand({ ...input, settings: { ...input.settings, userId: ids.otherOwner } })).toThrow("owner");
  });
});
