import { z } from "zod";

import { MoneyValue } from "../../domain/money";
import type { SavingsGoalState, SavingsMilestoneState } from "../../domain/savings-goal";

const id = z.string().uuid();
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const version = z.number().int().nonnegative();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const milestone = z.object({ id, amount: money, state: z.enum(["LOCKED", "ELIGIBLE", "REACHED_PENDING_REVIEW", "UNLOCKED"]), version, reviewedAt: z.iso.datetime().optional() }).strict();
const goal = z.object({ id, userId: id, state: z.enum(["ACTIVE", "PAUSED", "COMPLETED"]), version }).strict();
const review = z.object({ userId: id, idempotencyKey: key, reviewedAt: z.iso.datetime(), currentAmount: money, expectedGoalVersion: version, expectedMilestoneVersion: version, expectedNextMilestoneVersion: version.optional(), goal, milestone, nextMilestone: milestone.optional() }).strict();
const visibility = z.object({ userId: id, idempotencyKey: key, expectedVersion: version, settings: z.object({ id, userId: id, protectedSavingsHidden: z.boolean(), version }).strict(), visibility: z.enum(["HIDDEN", "VISIBLE"]) }).strict();
type MilestoneCas = { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly nextState: SavingsMilestoneState; readonly nextVersion: number; readonly reviewedAt?: string };

function atOrAbove(current: string, target: string): boolean { return !MoneyValue.parse(current).subtract(MoneyValue.parse(target)).raw.startsWith("-"); }

export function createMilestoneReviewCommand(input: unknown): {
  readonly milestones: readonly MilestoneCas[];
  readonly goal?: { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly nextState: SavingsGoalState; readonly nextVersion: number };
  readonly audit: { readonly action: "savings_goal.milestone_reviewed"; readonly userId: string; readonly entityId: string };
  readonly outbox: { readonly type: "savings_goal.milestone_reviewed"; readonly aggregateId: string; readonly idempotencyKey: string; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
} {
  const command = review.parse(input);
  if (command.userId !== command.goal.userId) throw new RangeError("Cross-owner savings goal data is not allowed");
  if (command.goal.version !== command.expectedGoalVersion || command.milestone.version !== command.expectedMilestoneVersion || (command.nextMilestone !== undefined && command.nextMilestone.version !== command.expectedNextMilestoneVersion)) throw new RangeError("Savings goal version is stale");
  if (command.goal.state !== "ACTIVE" || command.milestone.state !== "REACHED_PENDING_REVIEW") throw new RangeError("Milestone review is not allowed from the current state");
  if (!atOrAbove(command.currentAmount, command.milestone.amount)) throw new RangeError("Milestone target has not been reached");
  if (command.nextMilestone !== undefined && command.nextMilestone.state !== "LOCKED") throw new RangeError("The next milestone must be locked");
  const milestones: readonly MilestoneCas[] = Object.freeze([{ id: command.milestone.id, userId: command.userId, expectedVersion: command.expectedMilestoneVersion, nextState: "UNLOCKED", nextVersion: command.milestone.version + 1, reviewedAt: command.reviewedAt }, ...(command.nextMilestone === undefined ? [] : [{ id: command.nextMilestone.id, userId: command.userId, expectedVersion: command.expectedNextMilestoneVersion!, nextState: "ELIGIBLE" as const, nextVersion: command.nextMilestone.version + 1 }])]);
  return Object.freeze({
    milestones,
    ...(command.nextMilestone === undefined ? { goal: { id: command.goal.id, userId: command.userId, expectedVersion: command.expectedGoalVersion, nextState: "COMPLETED" as const, nextVersion: command.goal.version + 1 } } : {}),
    audit: { action: "savings_goal.milestone_reviewed" as const, userId: command.userId, entityId: command.goal.id },
    outbox: { type: "savings_goal.milestone_reviewed" as const, aggregateId: command.goal.id, idempotencyKey: command.idempotencyKey, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}

export function createProtectedSavingsVisibilityCommand(input: unknown): {
  readonly settings: { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly protectedSavingsHidden: boolean; readonly nextVersion: number };
  readonly audit: { readonly action: "settings.protected_savings_visibility_changed"; readonly userId: string; readonly entityId: string };
  readonly outbox: { readonly type: "settings.protected_savings_visibility_changed"; readonly aggregateId: string; readonly idempotencyKey: string; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
} {
  const command = visibility.parse(input);
  if (command.userId !== command.settings.userId) throw new RangeError("Cross-owner settings data is not allowed");
  if (command.settings.version !== command.expectedVersion) throw new RangeError("Settings version is stale");
  return Object.freeze({
    settings: { id: command.settings.id, userId: command.userId, expectedVersion: command.expectedVersion, protectedSavingsHidden: command.visibility === "HIDDEN", nextVersion: command.settings.version + 1 },
    audit: { action: "settings.protected_savings_visibility_changed" as const, userId: command.userId, entityId: command.settings.id },
    outbox: { type: "settings.protected_savings_visibility_changed" as const, aggregateId: command.settings.id, idempotencyKey: command.idempotencyKey, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}
