import "server-only";

import { createHash } from "node:crypto";

import { createImpulseWriteCommand } from "../app/impulse/impulse-service";
import { transitionPaydayCycle } from "../app/payday/payday-state-machine";
import { createPaydayWriteCommand } from "../app/payday/payday-service";
import { createRecurringTransitionCommand } from "../app/recurring/recurring-service";
import { createMilestoneReviewCommand } from "../app/savings-goals/savings-goal-state-machine";
import { createTransactionWriteCommand } from "../app/transactions/transaction-service";
import { parseImpulseCooldownPolicy } from "../domain/impulse";
import { createDailyCheckinCommand } from "../checkin/checkin-service";
import { Prisma } from "../../generated/prisma/client";
import { getPrisma } from "../prisma";

export type MutationResult = "APPLIED" | "IDEMPOTENT";

export interface UpdateBudgetLimitInput {
  readonly userId: string;
  readonly budgetId: string;
  readonly limitAmount: string;
  readonly expectedVersion: number;
  readonly idempotencyKey: string;
}

export interface CreateImpulseInput {
  readonly userId: string;
  readonly id: string;
  readonly item: string;
  readonly amount: string;
  readonly reason: string;
  readonly intent: "NEED" | "WANT" | "NOT_SURE";
  readonly categoryId: string;
  readonly skipOptionalCooldown: boolean;
  readonly idempotencyKey: string;
  readonly now: string;
}

export interface DecideImpulseInput {
  readonly userId: string;
  readonly impulseId: string;
  readonly expectedState: string;
  readonly expectedVersion: number;
  readonly action: "buy" | "skip" | "extend_wait";
  readonly idempotencyKey: string;
  readonly now: string;
}

export interface ReviewMilestoneInput {
  readonly userId: string;
  readonly goalId: string;
  readonly milestoneId: string;
  readonly expectedGoalVersion: number;
  readonly expectedMilestoneVersion: number;
  readonly idempotencyKey: string;
  readonly reviewedAt: string;
}

export interface ProposePaydayInput {
  readonly userId: string;
  readonly id: string;
  readonly incomeAmount: string;
  readonly paydayDate: string;
  readonly endDate: string;
  readonly idempotencyKey: string;
}

export interface ConfirmPaydayInput {
  readonly userId: string;
  readonly cycleId: string;
  readonly expectedVersion: number;
  readonly idempotencyKey: string;
  readonly allocations?: readonly { readonly id: string; readonly name: string; readonly amount: string; readonly isReserved: boolean }[];
}

export interface EditPaydayAllocationsInput {
  readonly userId: string;
  readonly cycleId: string;
  readonly expectedVersion: number;
  readonly idempotencyKey: string;
  readonly allocations: readonly { readonly id: string; readonly name: string; readonly amount: string; readonly isReserved: boolean }[];
}

export interface AdvancePaydayCycleInput {
  readonly userId: string;
  readonly cycleId: string;
  readonly expectedVersion: number;
  readonly event: "allocation_posted" | "allocation_effective";
  readonly idempotencyKey: string;
}

export interface SaveRecurringExpenseInput {
  readonly userId: string;
  readonly recurringExpenseId: string | null;
  readonly id: string;
  readonly occurrenceId: string;
  readonly name: string;
  readonly amount: string;
  readonly priority: "ESSENTIAL" | "IMPORTANT" | "OPTIONAL";
  readonly dueDay: number;
  readonly dueDate: string;
  readonly categoryId: string | null;
  readonly isEnabled: boolean;
  readonly isOneOff: boolean;
  readonly idempotencyKey: string;
}

export interface RecordRecurringOccurrenceInput {
  readonly userId: string;
  readonly occurrenceId: string;
  readonly expectedVersion: number;
  readonly event: "generate" | "mark_due" | "open" | "record_partial" | "record_paid" | "mark_overdue" | "skip" | "cancel";
  readonly paymentAmount?: string;
  readonly idempotencyKey: string;
}

export interface SubmitDailyCheckinInput {
  readonly userId: string;
  readonly id: string;
  readonly followedPlan: boolean;
  readonly reason?: "UNEXPECTED_EXPENSE" | "IMPULSE_PURCHASE" | "TRANSPORT" | "FOOD" | "EMERGENCY" | "OTHER";
  readonly notes?: string;
  readonly idempotencyKey: string;
  readonly now: string;
}

export interface WorkflowMutationService {
  updateBudgetLimit(input: UpdateBudgetLimitInput): Promise<MutationResult>;
  createImpulse(input: CreateImpulseInput): Promise<MutationResult>;
  decideImpulse(input: DecideImpulseInput): Promise<MutationResult>;
  reviewMilestone(input: ReviewMilestoneInput): Promise<MutationResult>;
  proposePayday(input: ProposePaydayInput): Promise<MutationResult>;
  confirmPaydayAllocations(input: ConfirmPaydayInput): Promise<MutationResult>;
  editPaydayAllocations(input: EditPaydayAllocationsInput): Promise<MutationResult>;
  advancePaydayCycle(input: AdvancePaydayCycleInput): Promise<MutationResult>;
  saveRecurringExpense(input: SaveRecurringExpenseInput): Promise<MutationResult>;
  recordRecurringOccurrence(input: RecordRecurringOccurrenceInput): Promise<MutationResult>;
  submitDailyCheckin(input: SubmitDailyCheckinInput): Promise<MutationResult>;
}

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function stale(message: string): never {
  throw new RangeError(message);
}

function notOwned(resource: string): never {
  throw new RangeError(`${resource} is not owned by the authenticated user`);
}

function json(value: Record<string, unknown>): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function paydayCycleSnapshot(cycle: { readonly id: string; readonly userId: string; readonly state: string; readonly incomeAmount: { toFixed(fractionDigits: number): string }; readonly paydayDate: Date; readonly startDate: Date; readonly endDate: Date; readonly version: number }) {
  return {
    id: cycle.id,
    userId: cycle.userId,
    state: cycle.state,
    incomeAmount: cycle.incomeAmount.toFixed(2),
    paydayDate: cycle.paydayDate.toISOString().slice(0, 10),
    startDate: cycle.startDate.toISOString().slice(0, 10),
    endDate: cycle.endDate.toISOString().slice(0, 10),
    version: cycle.version,
  };
}

/**
 * Atomic persistence adapter for the already-accepted deterministic command
 * builders. Every mutation writes its audit/outbox descriptor in the same
 * transaction as the aggregate write; duplicate client retry keys no-op.
 */
export function createWorkflowMutationService(prisma = getPrisma()): WorkflowMutationService {
  return {
    async updateBudgetLimit(input) {
      return prisma.$transaction(async (tx) => {
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } })) return "IDEMPOTENT";
        const updated = await tx.budget.updateMany({
          where: { id: input.budgetId, userId: input.userId, isArchived: false, version: input.expectedVersion },
          data: { limitAmount: input.limitAmount, version: { increment: 1 } },
        });
        if (updated.count !== 1) {
          const budget = await tx.budget.findFirst({ where: { id: input.budgetId, userId: input.userId, isArchived: false }, select: { id: true } });
          if (budget === null) notOwned("Budget");
          stale("Budget is stale");
        }
        const payload = { limitAmount: input.limitAmount, expectedVersion: input.expectedVersion, nextVersion: input.expectedVersion + 1 };
        await tx.auditLog.create({ data: { userId: input.userId, entityType: "Budget", entityId: input.budgetId, action: "budget.limit_updated", data: payload } });
        await tx.outboxEvent.create({ data: { userId: input.userId, type: "budget.limit_updated", aggregateType: "Budget", aggregateId: input.budgetId, idempotencyKey: input.idempotencyKey, payload } });
        return "APPLIED";
      });
    },

    async createImpulse(input) {
      return prisma.$transaction(async (tx) => {
        const stateKey = `${input.idempotencyKey}:state`;
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: stateKey }, select: { id: true } })) return "IDEMPOTENT";
        const [settings, categories] = await Promise.all([
          tx.userSettings.findUnique({ where: { userId: input.userId }, select: { cooldownRules: true, version: true } }),
          tx.category.findMany({ where: { userId: input.userId, isArchived: false }, select: { id: true } }),
        ]);
        if (settings === null || !categories.some((category) => category.id === input.categoryId)) notOwned("Impulse category");
        const policy = parseImpulseCooldownPolicy({ ownerId: input.userId, version: settings.version, cooldownRules: settings.cooldownRules });
        const command = createImpulseWriteCommand(input, { ownerId: input.userId, policy, categoryIds: categories.map((category) => category.id) });
        if (command.impulse.operation !== "CREATE") throw new TypeError("Impulse create command was expected");
        await tx.impulsePurchase.create({ data: { id: command.impulse.id, userId: input.userId, categoryId: command.impulse.categoryId, name: command.impulse.item, reason: command.impulse.reason, intent: command.impulse.intent, amount: command.impulse.amount, state: command.impulse.state, dueAt: new Date(command.impulse.dueAt), decisionExpiresAt: new Date(command.impulse.decisionExpiresAt), version: command.impulse.version, extensionCount: command.impulse.extensionCount, idempotencyKey: input.idempotencyKey } });
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: json(command.audit.data) } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, payload: json(command.outbox.payload) } });
        if (command.scheduledNotification !== undefined) await tx.outboxEvent.create({ data: { userId: input.userId, type: command.scheduledNotification.type, aggregateType: "ImpulsePurchase", aggregateId: input.id, expectedState: command.scheduledNotification.expectedState, dueAt: new Date(command.scheduledNotification.dueAt), idempotencyKey: command.scheduledNotification.idempotencyKey, payload: { expectedVersion: command.scheduledNotification.expectedVersion } } });
        if (command.scheduledDecisionTimeout !== undefined) await tx.outboxEvent.create({ data: { userId: input.userId, type: command.scheduledDecisionTimeout.type, aggregateType: command.scheduledDecisionTimeout.data.aggregateType, aggregateId: command.scheduledDecisionTimeout.data.aggregateId, expectedState: command.scheduledDecisionTimeout.expectedState, dueAt: new Date(command.scheduledDecisionTimeout.dueAt), idempotencyKey: command.scheduledDecisionTimeout.idempotencyKey, payload: command.scheduledDecisionTimeout.data.payload } });
        return "APPLIED";
      });
    },

    async decideImpulse(input) {
      return prisma.$transaction(async (tx) => {
        const stateKey = `${input.idempotencyKey}:state`;
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: stateKey }, select: { id: true } })) return "IDEMPOTENT";
        const impulse = await tx.impulsePurchase.findFirst({ where: { id: input.impulseId, userId: input.userId }, select: { id: true, userId: true, categoryId: true, state: true, amount: true, version: true, extensionCount: true, dueAt: true, decisionExpiresAt: true } });
        if (impulse === null || impulse.categoryId === null) notOwned("Impulse purchase");
        const [settings, categories] = await Promise.all([
          tx.userSettings.findUnique({ where: { userId: input.userId }, select: { cooldownRules: true, version: true } }),
          tx.category.findMany({ where: { userId: input.userId, isArchived: false }, select: { id: true } }),
        ]);
        if (settings === null) notOwned("Impulse settings");
        const policy = parseImpulseCooldownPolicy({ ownerId: input.userId, version: settings.version, cooldownRules: settings.cooldownRules });
        const command = createImpulseWriteCommand({ id: input.impulseId, action: input.action, expectedState: input.expectedState, expectedVersion: input.expectedVersion, idempotencyKey: input.idempotencyKey }, { ownerId: input.userId, policy, categoryIds: categories.map((category) => category.id), now: input.now, impulse: { ...impulse, categoryId: impulse.categoryId, amount: impulse.amount.toFixed(2), dueAt: impulse.dueAt.toISOString(), decisionExpiresAt: impulse.decisionExpiresAt?.toISOString() } });
        if (command.impulse.operation !== "CAS") throw new TypeError("Impulse transition command was expected");
        const patch = command.impulse.patch;
        const updated = await tx.impulsePurchase.updateMany({ where: { id: input.impulseId, userId: input.userId, state: command.impulse.expectedState, version: command.impulse.expectedVersion }, data: { state: command.impulse.nextState, version: command.impulse.nextVersion, extensionCount: typeof patch.extensionCount === "number" ? patch.extensionCount : undefined, dueAt: typeof patch.dueAt === "string" ? new Date(patch.dueAt) : undefined, decisionExpiresAt: typeof patch.decisionExpiresAt === "string" ? new Date(patch.decisionExpiresAt) : undefined, decidedAt: typeof patch.decidedAt === "string" ? new Date(patch.decidedAt) : undefined } });
        if (updated.count !== 1) stale("Impulse purchase is stale");
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: json(command.audit.data) } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, payload: json(command.outbox.payload) } });
        return "APPLIED";
      });
    },

    async reviewMilestone(input) {
      return prisma.$transaction(async (tx) => {
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } })) return "IDEMPOTENT";
        const goal = await tx.savingsGoal.findFirst({ where: { id: input.goalId, userId: input.userId }, include: { milestones: { orderBy: { amount: "asc" } } } });
        if (goal === null) notOwned("Savings goal");
        const command = createMilestoneReviewCommand(input, { currentAmount: goal.currentAmount.toFixed(2), goal: { id: goal.id, userId: goal.userId, state: goal.state, version: goal.version, milestoneCount: goal.milestones.length }, milestones: goal.milestones.map((milestone) => ({ id: milestone.id, savingsGoalId: milestone.savingsGoalId, amount: milestone.amount.toFixed(2), state: milestone.state, version: milestone.version, expectedVersion: milestone.version, ...(milestone.reviewedAt === null ? {} : { reviewedAt: milestone.reviewedAt.toISOString() }) })) });
        for (const milestone of command.milestones) {
          const updated = await tx.savingsMilestone.updateMany({ where: { id: milestone.id, savingsGoalId: input.goalId, state: milestone.expectedState, version: milestone.expectedVersion }, data: { state: milestone.nextState, version: milestone.nextVersion, reviewedAt: milestone.reviewedAt === undefined ? undefined : new Date(milestone.reviewedAt) } });
          if (updated.count !== 1) stale("Savings milestone is stale");
        }
        if (command.goal !== undefined) {
          const updated = await tx.savingsGoal.updateMany({ where: { id: command.goal.id, userId: input.userId, state: command.goal.expectedState, version: command.goal.expectedVersion }, data: { state: command.goal.nextState, version: command.goal.nextVersion } });
          if (updated.count !== 1) stale("Savings goal is stale");
        }
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, payload: command.outbox.payload } });
        return "APPLIED";
      });
    },

    async proposePayday(input) {
      return prisma.$transaction(async (tx) => {
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } })) return "IDEMPOTENT";
        const transition = transitionPaydayCycle({ state: "OPEN", version: 0, expectedVersion: 0, event: "salary_received" });
        await tx.paydayCycle.create({ data: { id: input.id, userId: input.userId, state: transition.state, incomeAmount: input.incomeAmount, paydayDate: dateOnly(input.paydayDate), startDate: dateOnly(input.paydayDate), endDate: dateOnly(input.endDate), version: transition.version } });
        await tx.auditLog.create({ data: { userId: input.userId, entityType: "PaydayCycle", entityId: input.id, action: "payday.salary_proposed", data: { incomeAmount: input.incomeAmount, paydayDate: input.paydayDate } } });
        await tx.outboxEvent.create({ data: { userId: input.userId, type: "payday.salary_proposed", aggregateType: "PaydayCycle", aggregateId: input.id, expectedState: "OPEN", idempotencyKey: input.idempotencyKey, effectiveLocalDate: dateOnly(input.paydayDate), payload: { state: transition.state, version: transition.version } } });
        return "APPLIED";
      });
    },

    async confirmPaydayAllocations(input) {
      return prisma.$transaction(async (tx) => {
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } })) return "IDEMPOTENT";
        const cycle = await tx.paydayCycle.findFirst({ where: { id: input.cycleId, userId: input.userId }, include: { allocations: true } });
        if (cycle === null) notOwned("Payday cycle");
        const allocations = input.allocations ?? cycle.allocations.map((allocation) => ({ id: allocation.id, name: allocation.name, amount: allocation.amount.toFixed(2), isReserved: allocation.isReserved }));
        const command = createPaydayWriteCommand({ userId: input.userId, idempotencyKey: input.idempotencyKey, cycle: paydayCycleSnapshot(cycle), event: "allocate_confirm", expectedVersion: input.expectedVersion, allocations });
        const updated = await tx.paydayCycle.updateMany({ where: { id: command.cycle.id, userId: input.userId, state: command.cycle.expectedState, version: command.cycle.expectedVersion }, data: { state: command.cycle.nextState, version: command.cycle.nextVersion } });
        if (updated.count !== 1) stale("Payday cycle is stale");
        if (input.allocations !== undefined) await tx.paydayAllocation.createMany({ data: command.allocations.map((allocation) => ({ id: allocation.id, paydayCycleId: allocation.paydayCycleId, name: allocation.name, amount: allocation.amount, isReserved: allocation.isReserved, isRepresented: allocation.isRepresented })) });
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: json(command.audit.data) } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, effectiveLocalDate: dateOnly(cycle.paydayDate.toISOString().slice(0, 10)), payload: json(command.outbox.payload) } });
        return "APPLIED";
      });
    },

    async editPaydayAllocations(input) {
      return prisma.$transaction(async (tx) => {
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } })) return "IDEMPOTENT";
        const cycle = await tx.paydayCycle.findFirst({ where: { id: input.cycleId, userId: input.userId }, include: { allocations: true } });
        if (cycle === null) notOwned("Payday cycle");
        const command = createPaydayWriteCommand({ userId: input.userId, idempotencyKey: input.idempotencyKey, cycle: paydayCycleSnapshot(cycle), event: "allocation_edit", expectedVersion: input.expectedVersion, allocations: input.allocations });
        const updated = await tx.paydayCycle.updateMany({ where: { id: command.cycle.id, userId: input.userId, state: command.cycle.expectedState, version: command.cycle.expectedVersion }, data: { state: command.cycle.nextState, version: command.cycle.nextVersion } });
        if (updated.count !== 1) stale("Payday cycle is stale");
        // These are a PROPOSED draft, not posted financial records. The audit payload
        // preserves the replaced draft identities before the replacement is written.
        await tx.paydayAllocation.deleteMany({ where: { paydayCycleId: cycle.id } });
        await tx.paydayAllocation.createMany({ data: command.allocations.map((allocation) => ({ id: allocation.id, paydayCycleId: allocation.paydayCycleId, name: allocation.name, amount: allocation.amount, isReserved: allocation.isReserved, isRepresented: allocation.isRepresented })) });
        const payload = { ...command.audit.data, replacedAllocationIds: cycle.allocations.map((allocation) => allocation.id) };
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: json(payload) } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, effectiveLocalDate: dateOnly(cycle.paydayDate.toISOString().slice(0, 10)), payload: json(payload) } });
        return "APPLIED";
      });
    },

    async advancePaydayCycle(input) {
      return prisma.$transaction(async (tx) => {
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } })) return "IDEMPOTENT";
        const cycle = await tx.paydayCycle.findFirst({ where: { id: input.cycleId, userId: input.userId }, select: { id: true, userId: true, state: true, incomeAmount: true, paydayDate: true, startDate: true, endDate: true, version: true } });
        if (cycle === null) notOwned("Payday cycle");
        const command = createPaydayWriteCommand({ userId: input.userId, idempotencyKey: input.idempotencyKey, cycle: paydayCycleSnapshot(cycle), event: input.event, expectedVersion: input.expectedVersion, allocations: [] });
        const updated = await tx.paydayCycle.updateMany({ where: { id: command.cycle.id, userId: input.userId, state: command.cycle.expectedState, version: command.cycle.expectedVersion }, data: { state: command.cycle.nextState, version: command.cycle.nextVersion } });
        if (updated.count !== 1) stale("Payday cycle is stale");
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: json(command.audit.data) } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, effectiveLocalDate: dateOnly(cycle.paydayDate.toISOString().slice(0, 10)), payload: json(command.outbox.payload) } });
        return "APPLIED";
      });
    },

    async saveRecurringExpense(input) {
      return prisma.$transaction(async (tx) => {
        const outboxKey = `recurring-expense:${input.idempotencyKey}`;
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: outboxKey }, select: { id: true } })) return "IDEMPOTENT";
        if (input.categoryId !== null) {
          const category = await tx.category.findFirst({ where: { id: input.categoryId, userId: input.userId, isArchived: false }, select: { id: true } });
          if (category === null) notOwned("Recurring category");
        }
        const payload = { name: input.name, amount: input.amount, priority: input.priority, dueDay: input.dueDay, categoryId: input.categoryId, isEnabled: input.isEnabled, isOneOff: input.isOneOff };
        const expenseId = input.recurringExpenseId ?? input.id;
        if (input.recurringExpenseId === null) {
          await tx.recurringExpense.create({ data: { id: expenseId, userId: input.userId, ...payload } });
          await tx.recurringOccurrence.create({ data: { id: input.occurrenceId, recurringExpenseId: expenseId, dueDate: dateOnly(input.dueDate), state: "PLANNED", amountDue: input.amount, amountPaid: "0.00", version: 0 } });
        } else {
          const updated = await tx.recurringExpense.updateMany({ where: { id: expenseId, userId: input.userId }, data: payload });
          if (updated.count !== 1) notOwned("Recurring expense");
        }
        await tx.auditLog.create({ data: { userId: input.userId, entityType: "RecurringExpense", entityId: expenseId, action: input.recurringExpenseId === null ? "recurring.expense_created" : "recurring.expense_updated", data: payload } });
        await tx.outboxEvent.create({ data: { userId: input.userId, type: input.recurringExpenseId === null ? "recurring.expense_created" : "recurring.expense_updated", aggregateType: "RecurringExpense", aggregateId: expenseId, idempotencyKey: outboxKey, effectiveLocalDate: dateOnly(input.dueDate), payload } });
        return "APPLIED";
      });
    },

    async recordRecurringOccurrence(input) {
      return prisma.$transaction(async (tx) => {
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } })) return "IDEMPOTENT";
        const occurrence = await tx.recurringOccurrence.findFirst({ where: { id: input.occurrenceId, recurringExpense: { userId: input.userId } }, include: { recurringExpense: true } });
        if (occurrence === null) notOwned("Recurring occurrence");
        const command = createRecurringTransitionCommand({ userId: input.userId, idempotencyKey: input.idempotencyKey, occurrence: { id: occurrence.id, recurringExpenseId: occurrence.recurringExpenseId, dueDate: occurrence.dueDate.toISOString().slice(0, 10), state: occurrence.state, amountDue: occurrence.amountDue.toFixed(2), amountPaid: occurrence.amountPaid.toFixed(2), version: occurrence.version }, expense: { id: occurrence.recurringExpense.id, userId: occurrence.recurringExpense.userId, categoryId: occurrence.recurringExpense.categoryId, name: occurrence.recurringExpense.name, amount: occurrence.recurringExpense.amount.toFixed(2), priority: occurrence.recurringExpense.priority, dueDay: occurrence.recurringExpense.dueDay, isEnabled: occurrence.recurringExpense.isEnabled, isOneOff: occurrence.recurringExpense.isOneOff }, expectedVersion: input.expectedVersion, event: input.event, ...(input.paymentAmount === undefined ? {} : { paymentAmount: input.paymentAmount }) });
        const updated = await tx.recurringOccurrence.updateMany({ where: { id: command.occurrence.id, state: command.occurrence.expectedState, version: command.occurrence.expectedVersion, recurringExpense: { userId: input.userId } }, data: { state: command.occurrence.nextState, version: command.occurrence.nextVersion, amountPaid: "amountPaid" in command.occurrence ? command.occurrence.amountPaid : undefined } });
        if (updated.count !== 1) stale("Recurring occurrence is stale");
        if (command.paymentEffect !== undefined) {
          const accounts = await tx.financialAccount.findMany({ where: { userId: input.userId }, select: { id: true, userId: true, isSpendingAccount: true, accountType: true } });
          const spending = accounts.find((account) => account.isSpendingAccount);
          const clearing = accounts.find((account) => account.accountType === "OTHER" && account.id !== spending?.id);
          if (spending === undefined || clearing === undefined) notOwned("Recurring payment accounts");
          if (occurrence.recurringExpense.categoryId !== null) {
            const category = await tx.category.findFirst({ where: { id: occurrence.recurringExpense.categoryId, userId: input.userId, isArchived: false }, select: { id: true } });
            if (category === null) notOwned("Recurring payment category");
          }
          const transactionId = stableUuid(`recurring-payment:${input.userId}:${occurrence.id}:${input.idempotencyKey}`);
          const transactionKey = `${input.idempotencyKey}:transaction`;
          const transaction = createTransactionWriteCommand({
            userId: input.userId,
            idempotencyKey: transactionKey,
            transaction: { id: transactionId, kind: "EXPENSE", state: "POSTED", amount: command.paymentEffect.amount, currency: "LKR", effectiveDate: occurrence.dueDate.toISOString().slice(0, 10), expectedVersion: 0 },
            postings: [
              { id: stableUuid(`recurring-payment:debit:${transactionId}`), accountId: clearing.id, amount: command.paymentEffect.amount, direction: "DEBIT", status: "CLEARED", expectedVersion: 0 },
              { id: stableUuid(`recurring-payment:credit:${transactionId}`), accountId: spending.id, amount: command.paymentEffect.amount, direction: "CREDIT", status: "CLEARED", expectedVersion: 0 },
            ],
          });
          const effectiveDate = occurrence.dueDate.toISOString().slice(0, 10);
          await tx.transaction.create({ data: { id: transactionId, userId: input.userId, kind: "EXPENSE", state: "POSTED", amount: command.paymentEffect.amount, currency: "LKR", effectiveDate: dateOnly(effectiveDate), notes: `Recurring payment: ${occurrence.recurringExpense.name}`, source: "SYSTEM", idempotencyKey: transactionKey } });
          await tx.transactionPosting.createMany({ data: transaction.postings.map((posting) => ({ id: posting.id, userId: input.userId, transactionId, accountId: posting.accountId, ...(posting.accountId === spending.id && occurrence.recurringExpense.categoryId !== null ? { categoryId: occurrence.recurringExpense.categoryId } : {}), recurringOccurrenceId: occurrence.id, amount: posting.amount, direction: posting.direction, status: posting.status, merchant: occurrence.recurringExpense.name, effectiveDate: dateOnly(effectiveDate), notes: `Recurring payment: ${occurrence.recurringExpense.name}`, recurring: true, source: "SYSTEM" })) });
          await tx.auditLog.create({ data: { userId: input.userId, entityType: "Transaction", entityId: transactionId, action: transaction.audit.action, data: json(transaction.audit.payload) } });
          await tx.outboxEvent.create({ data: { userId: input.userId, type: transaction.outbox.type, aggregateType: "Transaction", aggregateId: transactionId, idempotencyKey: transaction.outbox.idempotencyKey, effectiveLocalDate: dateOnly(effectiveDate), payload: json(transaction.outbox.payload) } });
        }
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: json(command.audit.data) } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, effectiveLocalDate: dateOnly(command.outbox.effectiveLocalDate), payload: json(command.outbox.payload) } });
        return "APPLIED";
      });
    },

    async submitDailyCheckin(input) {
      return prisma.$transaction(async (tx) => {
        const outboxKey = `${input.idempotencyKey}:checkin`;
        if (await tx.outboxEvent.findUnique({ where: { idempotencyKey: outboxKey }, select: { id: true } })) return "IDEMPOTENT";
        const settings = await tx.userSettings.findUnique({ where: { userId: input.userId }, select: { timeZone: true } });
        if (settings === null) notOwned("Check-in settings");
        const localDate = localDateInZone(input.now, settings.timeZone);
        const existing = await tx.financialCheckin.findMany({ where: { userId: input.userId, effectiveLocalDate: dateOnly(localDate) }, select: { effectiveLocalDate: true } });
        const command = createDailyCheckinCommand(input, { userId: input.userId, zone: settings.timeZone, openingWallTime: "00:00", closingLocalDate: localDate }, { effectiveDates: existing.map((checkin) => checkin.effectiveLocalDate.toISOString().slice(0, 10)) }, { now: input.now });
        await tx.financialCheckin.create({ data: { id: command.command.id, userId: command.command.userId, effectiveLocalDate: dateOnly(command.command.effectiveLocalDate), followedPlan: command.command.followedPlan, reason: command.command.reason, notes: command.command.notes, submittedAt: new Date(command.command.submittedAt) } });
        await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
        await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, idempotencyKey: command.outbox.idempotencyKey, effectiveLocalDate: dateOnly(command.command.effectiveLocalDate), payload: command.outbox.payload } });
        return "APPLIED";
      });
    },
  };
}

function localDateInZone(instant: string, zone: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) throw new TypeError("Check-in time is invalid");
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
