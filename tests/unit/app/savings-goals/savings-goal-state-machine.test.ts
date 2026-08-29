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

const goal = { id: ids.goal, userId: ids.owner, state: "ACTIVE" as const, version: 6, milestoneCount: 3 };
const milestones = [
  { id: ids.first, savingsGoalId: ids.goal, amount: "100.00", state: "ELIGIBLE" as const, version: 3, expectedVersion: 3 },
  { id: ids.second, savingsGoalId: ids.goal, amount: "250.00", state: "LOCKED" as const, version: 4, expectedVersion: 4 },
  { id: ids.third, savingsGoalId: ids.goal, amount: "500.00", state: "LOCKED" as const, version: 5, expectedVersion: 5 },
] as const;

function reviewInput(overrides: Record<string, unknown> = {}) {
  return {
    command: {
      userId: ids.owner,
      goalId: ids.goal,
      milestoneId: ids.first,
      idempotencyKey: "review-first",
      reviewedAt: "2026-08-29T10:00:00.000Z",
      expectedGoalVersion: 6,
      expectedMilestoneVersion: 3,
    },
    snapshot: {
      currentAmount: "100.00",
      goal,
      milestones: [{ ...milestones[0], state: "REACHED_PENDING_REVIEW" }, milestones[1], milestones[2]],
    },
    ...overrides,
  };
}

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
    const firstReview = reviewInput();
    const command = createMilestoneReviewCommand(firstReview.command, firstReview.snapshot);
    expect(command).toMatchObject({
      milestones: [
        { id: ids.first, savingsGoalId: ids.goal, owner: { relation: "SavingsGoal.userId", userId: ids.owner }, expectedVersion: 3, expectedState: "REACHED_PENDING_REVIEW", nextState: "UNLOCKED", nextVersion: 4, reviewedAt: "2026-08-29T10:00:00.000Z" },
        { id: ids.second, savingsGoalId: ids.goal, owner: { relation: "SavingsGoal.userId", userId: ids.owner }, expectedVersion: 4, expectedState: "LOCKED", nextState: "ELIGIBLE", nextVersion: 5 },
      ],
      audit: { userId: ids.owner, entityType: "SavingsGoal", entityId: ids.goal, action: "savings_goal.milestone_reviewed", data: { milestoneId: ids.first } },
      outbox: { userId: ids.owner, type: "savings_goal.milestone_reviewed", aggregateType: "SavingsGoal", aggregateId: ids.goal, expectedState: "ACTIVE", idempotencyKey: "review-first", payload: { milestoneId: ids.first } },
    });

    const finalReview = reviewInput({ command: { ...reviewInput().command, idempotencyKey: "review-final", milestoneId: ids.third, expectedMilestoneVersion: 5 }, snapshot: { currentAmount: "500.00", goal, milestones: [{ ...milestones[0], state: "UNLOCKED", reviewedAt: "2026-08-29T09:00:00.000Z" }, { ...milestones[1], state: "UNLOCKED", reviewedAt: "2026-08-29T09:30:00.000Z" }, { ...milestones[2], state: "REACHED_PENDING_REVIEW" }] } });
    const final = createMilestoneReviewCommand(finalReview.command, finalReview.snapshot);
    expect(final.goal).toEqual({ aggregate: "savings_goal", id: ids.goal, userId: ids.owner, expectedVersion: 6, expectedState: "ACTIVE", nextState: "COMPLETED", nextVersion: 7 });
  });

  it("rejects manual review before target, wrong lifecycle order, stale snapshots, malformed instants, and owner crossover", () => {
    const input = reviewInput({ idempotencyKey: "review-guards" });
    expect(() => createMilestoneReviewCommand(input.command, { ...input.snapshot, currentAmount: "99.99" })).toThrow("target");
    expect(() => createMilestoneReviewCommand(input.command, { ...input.snapshot, milestones: [{ ...milestones[0], state: "ELIGIBLE" }, milestones[1], milestones[2]] })).toThrow("not allowed");
    expect(() => createMilestoneReviewCommand(input.command, { ...input.snapshot, goal: { ...goal, userId: ids.otherOwner } })).toThrow("owner");
    expect(() => createMilestoneReviewCommand({ ...input.command, expectedGoalVersion: 5 }, input.snapshot)).toThrow("stale");
    expect(() => createMilestoneReviewCommand({ ...input.command, reviewedAt: "2026-08-29T10:00:00+05:30" }, input.snapshot)).toThrow();
    expect(() => createMilestoneReviewCommand(input.command, { ...input.snapshot, milestones: [{ ...milestones[0], state: "REACHED_PENDING_REVIEW" }, { ...milestones[1], state: "REACHED_PENDING_REVIEW" }, milestones[2]] })).toThrow("later");
    expect(() => createMilestoneReviewCommand(input.command, { ...input.snapshot, milestones: input.snapshot.milestones.slice(0, 1) })).toThrow("complete");
    expect(() => createMilestoneReviewCommand(input.command, { ...input.snapshot, milestones: [{ ...milestones[0], savingsGoalId: ids.otherOwner, state: "REACHED_PENDING_REVIEW" }, milestones[1], milestones[2]] })).toThrow("goal");
    expect(() => createMilestoneReviewCommand({ ...input.command, expectedMilestoneVersion: 2 }, input.snapshot)).toThrow("stale");
    expect(() => createMilestoneReviewCommand({ ...input.command, milestoneId: ids.third }, input.snapshot)).toThrow("first unfinished");
  });

  it("uses a settings-only versioned CAS for protected visibility without affecting financial inputs", () => {
    const input = { userId: ids.owner, idempotencyKey: "show-savings", expectedVersion: 2, settings: { id: ids.settings, userId: ids.owner, protectedSavingsHidden: true, version: 2 }, visibility: "VISIBLE" as const };
    const command = createProtectedSavingsVisibilityCommand(input);
    expect(command).toEqual({
      settings: { id: ids.settings, userId: ids.owner, expectedVersion: 2, protectedSavingsHidden: false, nextVersion: 3 },
      audit: { userId: ids.owner, entityType: "UserSettings", entityId: ids.settings, action: "settings.protected_savings_visibility_changed", data: { protectedSavingsHidden: false } },
      outbox: { userId: ids.owner, type: "settings.protected_savings_visibility_changed", aggregateType: "UserSettings", aggregateId: ids.settings, idempotencyKey: "show-savings", payload: { protectedSavingsHidden: false }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: "show-savings" } },
    });
    expect(() => createProtectedSavingsVisibilityCommand({ ...input, settings: { ...input.settings, version: 1 } })).toThrow("stale");
    expect(() => createProtectedSavingsVisibilityCommand({ ...input, settings: { ...input.settings, userId: ids.otherOwner } })).toThrow("owner");
  });
});
