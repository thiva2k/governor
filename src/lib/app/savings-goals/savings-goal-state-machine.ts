import { z } from "zod";

import { MoneyValue } from "../../domain/money";
import type { SavingsGoalState, SavingsMilestoneState } from "../../domain/savings-goal";

const id = z.string().uuid();
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const version = z.number().int().nonnegative();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const milestoneState = z.enum(["LOCKED", "ELIGIBLE", "REACHED_PENDING_REVIEW", "UNLOCKED"]);
const commandSchema = z.object({ userId: id, goalId: id, milestoneId: id, idempotencyKey: key, reviewedAt: z.iso.datetime(), expectedGoalVersion: version, expectedMilestoneVersion: version }).strict();
const snapshotMilestone = z.object({ id, savingsGoalId: id, amount: money, state: milestoneState, version, expectedVersion: version, reviewedAt: z.iso.datetime().optional() }).strict();
const snapshotSchema = z.object({ currentAmount: money, goal: z.object({ id, userId: id, state: z.enum(["ACTIVE", "PAUSED", "COMPLETED"]), version, milestoneCount: z.number().int().positive() }).strict(), milestones: z.array(snapshotMilestone) }).strict();

type MilestoneCas = { readonly aggregate: "savings_milestone"; readonly id: string; readonly savingsGoalId: string; readonly owner: { readonly relation: "SavingsGoal.userId"; readonly userId: string }; readonly expectedVersion: number; readonly expectedState: SavingsMilestoneState; readonly nextState: SavingsMilestoneState; readonly nextVersion: number; readonly reviewedAt?: string };

/** `trustedSnapshot` is an owner-scoped aggregate loaded by the DAL, never client input. */
export function createMilestoneReviewCommand(untrustedCommand: unknown, trustedSnapshot: unknown): {
  readonly milestones: readonly MilestoneCas[];
  readonly goal?: { readonly aggregate: "savings_goal"; readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly expectedState: "ACTIVE"; readonly nextState: SavingsGoalState; readonly nextVersion: number };
  readonly audit: { readonly userId: string; readonly entityType: "SavingsGoal"; readonly entityId: string; readonly action: "savings_goal.milestone_reviewed"; readonly data: { readonly milestoneId: string; readonly reviewedAt: string; readonly nextMilestoneId: string | null } };
  readonly outbox: { readonly userId: string; readonly type: "savings_goal.milestone_reviewed"; readonly aggregateType: "SavingsGoal"; readonly aggregateId: string; readonly expectedState: "ACTIVE"; readonly idempotencyKey: string; readonly payload: { readonly milestoneId: string; readonly reviewedAt: string; readonly nextMilestoneId: string | null }; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
} {
  const command = commandSchema.parse(untrustedCommand);
  const snapshot = snapshotSchema.parse(trustedSnapshot);
  if (command.userId !== snapshot.goal.userId) throw new RangeError("Cross-owner savings goal data is not allowed");
  if (command.goalId !== snapshot.goal.id) throw new RangeError("Savings goal identity does not match trusted snapshot");
  if (command.expectedGoalVersion !== snapshot.goal.version) throw new RangeError("Savings goal version is stale");
  if (snapshot.milestones.length !== snapshot.goal.milestoneCount) throw new RangeError("Savings milestone snapshot is not complete");

  const ids = new Set<string>();
  const targets = new Set<string>();
  let previousTarget: MoneyValue | undefined;
  for (const item of snapshot.milestones) {
    if (item.savingsGoalId !== snapshot.goal.id) throw new RangeError("Milestone does not belong to the savings goal");
    if (item.expectedVersion !== item.version) throw new RangeError("Savings milestone version is stale");
    if (ids.has(item.id) || targets.has(item.amount)) throw new RangeError("Milestone IDs and target amounts must be unique");
    const target = MoneyValue.parse(item.amount);
    if (previousTarget !== undefined && !previousTarget.subtract(target).raw.startsWith("-")) throw new RangeError("Milestones must be ordered by increasing target amount");
    ids.add(item.id);
    targets.add(item.amount);
    previousTarget = target;
  }

  const currentIndex = snapshot.milestones.findIndex((item) => item.state !== "UNLOCKED");
  if (currentIndex < 0 || snapshot.goal.state !== "ACTIVE") throw new RangeError("Milestone review is not allowed from the current state");
  const current = snapshot.milestones[currentIndex];
  if (snapshot.milestones.slice(0, currentIndex).some((item) => item.state !== "UNLOCKED")) throw new RangeError("Prior milestones must be unlocked");
  if (current.id !== command.milestoneId) throw new RangeError("Only the first unfinished milestone may be reviewed");
  if (current.state !== "REACHED_PENDING_REVIEW") throw new RangeError("Milestone review is not allowed from the current state");
  if (snapshot.milestones.slice(currentIndex + 1).some((item) => item.state !== "LOCKED")) throw new RangeError("later milestones must remain locked");
  if (current.version !== command.expectedMilestoneVersion) throw new RangeError("Savings milestone version is stale");
  if (MoneyValue.parse(snapshot.currentAmount).subtract(MoneyValue.parse(current.amount)).raw.startsWith("-")) throw new RangeError("Milestone target has not been reached");

  const next = snapshot.milestones[currentIndex + 1];
  const owner = Object.freeze({ relation: "SavingsGoal.userId" as const, userId: command.userId });
  const milestones: readonly MilestoneCas[] = Object.freeze([
    { aggregate: "savings_milestone" as const, id: current.id, savingsGoalId: snapshot.goal.id, owner, expectedVersion: current.version, expectedState: current.state, nextState: "UNLOCKED" as const, nextVersion: current.version + 1, reviewedAt: command.reviewedAt },
    ...(next === undefined ? [] : [{ aggregate: "savings_milestone" as const, id: next.id, savingsGoalId: snapshot.goal.id, owner, expectedVersion: next.version, expectedState: next.state, nextState: "ELIGIBLE" as const, nextVersion: next.version + 1 }]),
  ]);
  const payload = Object.freeze({ milestoneId: current.id, reviewedAt: command.reviewedAt, nextMilestoneId: next?.id ?? null });
  return Object.freeze({
    milestones,
    ...(next === undefined ? { goal: { aggregate: "savings_goal" as const, id: snapshot.goal.id, userId: command.userId, expectedVersion: snapshot.goal.version, expectedState: "ACTIVE" as const, nextState: "COMPLETED" as const, nextVersion: snapshot.goal.version + 1 } } : {}),
    audit: { userId: command.userId, entityType: "SavingsGoal" as const, entityId: snapshot.goal.id, action: "savings_goal.milestone_reviewed" as const, data: payload },
    outbox: { userId: command.userId, type: "savings_goal.milestone_reviewed" as const, aggregateType: "SavingsGoal" as const, aggregateId: snapshot.goal.id, expectedState: "ACTIVE" as const, idempotencyKey: command.idempotencyKey, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}

const visibility = z.object({ userId: id, idempotencyKey: key, expectedVersion: version, settings: z.object({ id, userId: id, protectedSavingsHidden: z.boolean(), version }).strict(), visibility: z.enum(["HIDDEN", "VISIBLE"]) }).strict();

export function createProtectedSavingsVisibilityCommand(input: unknown): {
  readonly settings: { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly protectedSavingsHidden: boolean; readonly nextVersion: number };
  readonly audit: { readonly userId: string; readonly entityType: "UserSettings"; readonly entityId: string; readonly action: "settings.protected_savings_visibility_changed"; readonly data: { readonly protectedSavingsHidden: boolean } };
  readonly outbox: { readonly userId: string; readonly type: "settings.protected_savings_visibility_changed"; readonly aggregateType: "UserSettings"; readonly aggregateId: string; readonly idempotencyKey: string; readonly payload: { readonly protectedSavingsHidden: boolean }; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
} {
  const command = visibility.parse(input);
  if (command.userId !== command.settings.userId) throw new RangeError("Cross-owner settings data is not allowed");
  if (command.settings.version !== command.expectedVersion) throw new RangeError("Settings version is stale");
  const protectedSavingsHidden = command.visibility === "HIDDEN";
  return Object.freeze({
    settings: { id: command.settings.id, userId: command.userId, expectedVersion: command.expectedVersion, protectedSavingsHidden, nextVersion: command.settings.version + 1 },
    audit: { userId: command.userId, entityType: "UserSettings" as const, entityId: command.settings.id, action: "settings.protected_savings_visibility_changed" as const, data: { protectedSavingsHidden } },
    outbox: { userId: command.userId, type: "settings.protected_savings_visibility_changed" as const, aggregateType: "UserSettings" as const, aggregateId: command.settings.id, idempotencyKey: command.idempotencyKey, payload: { protectedSavingsHidden }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}
