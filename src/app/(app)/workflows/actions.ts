"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  createWorkflowMutationService,
  type WorkflowMutationService,
} from "../../../lib/workflows/workflow-mutation-service";
import { createPolicyFailure, isSessionOwner, PolicyError, type SessionOwner } from "../../../lib/policy/owner-policy";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

const id = z.string().uuid();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const idempotencyKey = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const version = z.coerce.number().int().nonnegative();

const budgetSchema = z.object({ budgetId: id, limitAmount: money, expectedVersion: version, idempotencyKey }).strict();
const impulseCreateSchema = z.object({ item: z.string().trim().min(1).max(200), amount: money, reason: z.string().trim().min(1).max(1000), intent: z.enum(["NEED", "WANT", "NOT_SURE"]), categoryId: id, cooldownChoice: z.enum(["WAIT", "DECIDE_NOW"]), idempotencyKey }).strict();
const impulseDecisionSchema = z.object({ impulseId: id, expectedState: z.enum(["DECISION"]), expectedVersion: version, action: z.enum(["buy", "skip", "extend_wait"]), idempotencyKey }).strict();
const milestoneSchema = z.object({ goalId: id, milestoneId: id, expectedGoalVersion: version, expectedMilestoneVersion: version, idempotencyKey }).strict();
const paydayProposalSchema = z.object({ incomeAmount: money, paydayDate: z.iso.date(), endDate: z.iso.date(), idempotencyKey }).strict().refine((value) => value.endDate >= value.paydayDate, { message: "payday range is invalid" });
const paydayConfirmationSchema = z.object({ cycleId: id, expectedVersion: version, idempotencyKey }).strict();
const paydayAllocationEditorSchema = z.object({ cycleId: id, expectedVersion: version, allocationCount: z.coerce.number().int().min(1).max(20), idempotencyKey }).strict();
const paydayAllocationSchema = z.object({ name: z.string().trim().min(1).max(120), amount: money, isReserved: z.enum(["true", "false"]) }).strict();
const paydayAdvanceSchema = z.object({ cycleId: id, expectedVersion: version, event: z.enum(["allocation_posted", "allocation_effective"]), idempotencyKey }).strict();
const recurringExpenseSchema = z.object({ recurringExpenseId: z.union([id, z.literal("")]).optional(), name: z.string().trim().min(1).max(160), amount: money, priority: z.enum(["ESSENTIAL", "IMPORTANT", "OPTIONAL"]), dueDay: z.coerce.number().int().min(1).max(31), dueDate: z.iso.date(), categoryId: z.union([id, z.literal("")]).optional(), isEnabled: z.enum(["true", "false"]), isOneOff: z.enum(["true", "false"]), idempotencyKey }).strict();
const recurringOccurrenceSchema = z.object({ occurrenceId: id, expectedVersion: version, event: z.enum(["generate", "mark_due", "open", "record_partial", "record_paid", "mark_overdue", "skip", "cancel"]), paymentAmount: z.union([money, z.literal("")]).optional(), idempotencyKey }).strict().superRefine((value, context) => {
  const needsAmount = value.event === "record_partial" || value.event === "record_paid";
  if (needsAmount && (value.paymentAmount === undefined || value.paymentAmount === "")) context.addIssue({ code: "custom", message: "payment amount is required" });
  if (!needsAmount && value.paymentAmount !== undefined && value.paymentAmount !== "") context.addIssue({ code: "custom", message: "payment amount is not allowed" });
});
const checkinSchema = z.object({ followedPlan: z.enum(["YES", "NO"]), reason: z.enum(["UNEXPECTED_EXPENSE", "IMPULSE_PURCHASE", "TRANSPORT", "FOOD", "EMERGENCY", "OTHER"]).optional(), notes: z.string().max(1000).optional(), idempotencyKey }).strict().superRefine((value, context) => {
  if (value.followedPlan === "YES" && value.reason !== undefined) context.addIssue({ code: "custom", message: "a yes check-in cannot have a reason" });
  if (value.followedPlan === "NO" && value.reason === undefined) context.addIssue({ code: "custom", message: "a no check-in requires a reason" });
});

export interface WorkflowActionDeps {
  readonly authOwner?: () => Promise<unknown>;
  readonly workflows?: Partial<WorkflowMutationService>;
  readonly now?: () => Date;
  readonly revalidate?: (path: string) => void;
}

async function ownerFrom(deps: WorkflowActionDeps): Promise<SessionOwner> {
  if (deps.authOwner === undefined) return authorizeSessionOwner();
  const raw = await deps.authOwner();
  if (raw === null || raw === undefined) throw new PolicyError(createPolicyFailure(401, "UNAUTHENTICATED", "missing session"));
  if (typeof raw !== "string" || !isSessionOwner(raw)) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "malformed session owner"));
  return raw;
}

function parse<T>(schema: z.ZodType<T>, formData: FormData): T {
  const value = schema.safeParse(Object.fromEntries(formData));
  if (!value.success) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid workflow input"));
  return value.data;
}

function parsePaydayAllocationEditor(formData: FormData): { readonly cycleId: string; readonly expectedVersion: number; readonly idempotencyKey: string; readonly allocations: readonly { readonly name: string; readonly amount: string; readonly isReserved: boolean }[] } {
  const base = paydayAllocationEditorSchema.safeParse({ cycleId: formData.get("cycleId"), expectedVersion: formData.get("expectedVersion"), allocationCount: formData.get("allocationCount"), idempotencyKey: formData.get("idempotencyKey") });
  if (!base.success) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid workflow input"));
  const expectedKeys = new Set(["cycleId", "expectedVersion", "allocationCount", "idempotencyKey"]);
  const allocations = Array.from({ length: base.data.allocationCount }, (_, index) => {
    const nameKey = `allocationName:${index}`;
    const amountKey = `allocationAmount:${index}`;
    const reservedKey = `allocationReserved:${index}`;
    expectedKeys.add(nameKey);
    expectedKeys.add(amountKey);
    expectedKeys.add(reservedKey);
    const value = paydayAllocationSchema.safeParse({ name: formData.get(nameKey), amount: formData.get(amountKey), isReserved: formData.getAll(reservedKey).at(-1) });
    if (!value.success) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid workflow input"));
    return Object.freeze({ name: value.data.name, amount: value.data.amount, isReserved: value.data.isReserved === "true" });
  });
  for (const key of formData.keys()) if (!key.startsWith("$ACTION_") && !expectedKeys.has(key)) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid workflow input"));
  return Object.freeze({ cycleId: base.data.cycleId, expectedVersion: base.data.expectedVersion, idempotencyKey: base.data.idempotencyKey, allocations });
}

function mutationError(error: unknown): never {
  if (error instanceof PolicyError) throw error;
  const message = error instanceof Error ? error.message : "workflow mutation failed";
  if (/stale|version/i.test(message)) throw new PolicyError(createPolicyFailure(409, "VERSION_MISMATCH", "this record changed before your update"));
  if (/not owned|owner/i.test(message)) throw new PolicyError(createPolicyFailure(403, "FORBIDDEN", "the requested record is unavailable"));
  throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid workflow input"));
}

async function execute(operation: () => Promise<unknown>): Promise<void> {
  try {
    await operation();
  } catch (error) {
    mutationError(error);
  }
}

function service(deps: WorkflowActionDeps): Partial<WorkflowMutationService> {
  return deps.workflows ?? createWorkflowMutationService();
}

function now(deps: WorkflowActionDeps): string {
  return (deps.now?.() ?? new Date()).toISOString();
}

function revalidate(deps: WorkflowActionDeps, ...paths: string[]): void {
  const invalidate = deps.revalidate ?? revalidatePath;
  for (const path of paths) invalidate(path);
}

export async function updateBudgetLimitAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(budgetSchema, formData);
  const apply = service(deps).updateBudgetLimit;
  if (apply === undefined) throw new Error("budget workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, ...input }));
  revalidate(deps, "/budgets", "/dashboard");
}

export async function createImpulseAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(impulseCreateSchema, formData);
  const apply = service(deps).createImpulse;
  if (apply === undefined) throw new Error("impulse workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, id: randomUUID(), item: input.item, amount: input.amount, reason: input.reason, intent: input.intent, categoryId: input.categoryId, skipOptionalCooldown: input.cooldownChoice === "DECIDE_NOW", idempotencyKey: input.idempotencyKey, now: now(deps) }));
  revalidate(deps, "/impulse", "/dashboard");
}

export async function decideImpulseAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(impulseDecisionSchema, formData);
  const apply = service(deps).decideImpulse;
  if (apply === undefined) throw new Error("impulse workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, impulseId: input.impulseId, expectedState: input.expectedState, expectedVersion: input.expectedVersion, action: input.action, idempotencyKey: input.idempotencyKey, now: now(deps) }));
  revalidate(deps, "/impulse", "/dashboard");
}

export async function confirmMilestoneAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(milestoneSchema, formData);
  const apply = service(deps).reviewMilestone;
  if (apply === undefined) throw new Error("goal workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, ...input, reviewedAt: now(deps) }));
  revalidate(deps, "/goals", "/dashboard");
}

export async function proposePaydayAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(paydayProposalSchema, formData);
  const apply = service(deps).proposePayday;
  if (apply === undefined) throw new Error("payday workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, id: randomUUID(), ...input }));
  revalidate(deps, "/payday", "/dashboard");
}

export async function confirmPaydayAllocationsAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(paydayConfirmationSchema, formData);
  const apply = service(deps).confirmPaydayAllocations;
  if (apply === undefined) throw new Error("payday workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, cycleId: input.cycleId, expectedVersion: input.expectedVersion, idempotencyKey: input.idempotencyKey }));
  revalidate(deps, "/payday", "/dashboard");
}

export async function editPaydayAllocationsAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parsePaydayAllocationEditor(formData);
  const apply = service(deps).editPaydayAllocations;
  if (apply === undefined) throw new Error("payday workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, cycleId: input.cycleId, expectedVersion: input.expectedVersion, idempotencyKey: input.idempotencyKey, allocations: input.allocations.map((allocation) => ({ id: randomUUID(), ...allocation })) }));
  revalidate(deps, "/payday", "/dashboard");
}

export async function advancePaydayCycleAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(paydayAdvanceSchema, formData);
  const apply = service(deps).advancePaydayCycle;
  if (apply === undefined) throw new Error("payday workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, ...input }));
  revalidate(deps, "/payday", "/dashboard");
}

export async function saveRecurringExpenseAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(recurringExpenseSchema, formData);
  const apply = service(deps).saveRecurringExpense;
  if (apply === undefined) throw new Error("recurring workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, recurringExpenseId: input.recurringExpenseId === undefined || input.recurringExpenseId === "" ? null : input.recurringExpenseId, id: randomUUID(), occurrenceId: randomUUID(), name: input.name, amount: input.amount, priority: input.priority, dueDay: input.dueDay, dueDate: input.dueDate, categoryId: input.categoryId === undefined || input.categoryId === "" ? null : input.categoryId, isEnabled: input.isEnabled === "true", isOneOff: input.isOneOff === "true", idempotencyKey: input.idempotencyKey }));
  revalidate(deps, "/recurring", "/dashboard");
}

export async function recordRecurringOccurrenceAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(recurringOccurrenceSchema, formData);
  const apply = service(deps).recordRecurringOccurrence;
  if (apply === undefined) throw new Error("recurring workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, occurrenceId: input.occurrenceId, expectedVersion: input.expectedVersion, event: input.event, ...(input.paymentAmount === undefined || input.paymentAmount === "" ? {} : { paymentAmount: input.paymentAmount }), idempotencyKey: input.idempotencyKey }));
  revalidate(deps, "/recurring", "/dashboard");
}

export async function submitDailyCheckinAction(formData: FormData, deps: WorkflowActionDeps = {}): Promise<void> {
  const ownerId = await ownerFrom(deps);
  const input = parse(checkinSchema, formData);
  const apply = service(deps).submitDailyCheckin;
  if (apply === undefined) throw new Error("check-in workflow adapter is unavailable");
  await execute(() => apply({ userId: ownerId, id: randomUUID(), followedPlan: input.followedPlan === "YES", ...(input.reason === undefined ? {} : { reason: input.reason }), ...(input.notes === undefined || input.notes.trim() === "" ? {} : { notes: input.notes }), idempotencyKey: input.idempotencyKey, now: now(deps) }));
  revalidate(deps, "/checkin", "/dashboard");
}
