import { z } from "zod";

import { parsePositiveExactMoney, resolveCooldownForAmount, type ImpulseCooldownPolicy, type ImpulseEvent, type ImpulseState } from "../../domain/impulse";
import { transitionImpulseState } from "./impulse-state-machine";

const id = z.string().uuid();
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const instant = z.iso.datetime();
const state = z.enum(["CREATED", "PENDING", "EXTENDED", "DECISION", "BOUGHT", "SKIPPED", "EXPIRED"]);
const action = z.enum(["due_reached", "buy", "skip", "extend_wait", "decision_timeout"]);
const createSchema = z.object({ userId: id, id, item: z.string().trim().min(1).max(200), reason: z.string().trim().min(1).max(1_000), categoryId: id, amount: z.string(), skipOptionalCooldown: z.boolean().optional(), now: instant, idempotencyKey: key }).strict();
const transitionSchema = z.object({ action, impulse: z.object({ id, userId: id, categoryId: id, state, amount: z.string(), version: z.number().int().nonnegative(), extensionCount: z.number().int().nonnegative() }).strip(), dueAt: instant, decisionExpiresAt: instant.optional(), now: instant, idempotencyKey: key }).strict();

type ImpulseWrite = {
  readonly operation: "CREATE" | "PATCH";
  readonly id: string;
  readonly userId: string;
  readonly categoryId: string;
  readonly state: ImpulseState;
  readonly amount: string;
  readonly version: number;
  readonly extensionCount: number;
  readonly dueAt: string;
  readonly decisionExpiresAt: string;
  readonly expectedState?: ImpulseState;
  readonly expectedVersion?: number;
  readonly item?: string;
  readonly reason?: string;
  readonly decidedAt?: string;
};

/** Returns persistence descriptors only; the caller executes these atomically with audit and outbox rows. */
export function createImpulseWriteCommand(input: unknown, trusted: { readonly ownerId: string; readonly policy: ImpulseCooldownPolicy; readonly categoryIds: readonly string[] }): {
  readonly impulse: ImpulseWrite;
  readonly audit: { readonly userId: string; readonly entityType: "ImpulsePurchase"; readonly entityId: string; readonly action: string; readonly data: Record<string, unknown> };
  readonly outbox: { readonly userId: string; readonly type: "impulse.state_changed"; readonly aggregateType: "ImpulsePurchase"; readonly aggregateId: string; readonly expectedState: ImpulseState; readonly idempotencyKey: string; readonly payload: Record<string, unknown>; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
  readonly scheduledNotification: { readonly type: "impulse.cooldown_due" | "impulse.decision_timeout"; readonly dueAt: string; readonly expectedState: ImpulseState; readonly expectedVersion: number; readonly idempotencyKey: string };
} {
  const create = createSchema.safeParse(input);
  if (create.success) return createCommand(create.data, trusted);
  const transition = transitionSchema.parse(input);
  return transitionCommand(transition, trusted);
}

function createCommand(command: z.infer<typeof createSchema>, trusted: { readonly ownerId: string; readonly policy: ImpulseCooldownPolicy; readonly categoryIds: readonly string[] }) {
  validateTrusted(command.userId, command.categoryId, trusted);
  const amount = parsePositiveExactMoney(command.amount).raw;
  const cooldown = resolveCooldownForAmount(trusted.policy, amount);
  if (cooldown.optional && command.skipOptionalCooldown === undefined) throw new RangeError("optional cooldown requires an explicit choice");
  const skipped = cooldown.optional && command.skipOptionalCooldown;
  const nextState: ImpulseState = skipped ? "DECISION" : "PENDING";
  const dueAt = skipped ? command.now : addMinutes(command.now, cooldown.waitMinutes);
  const decisionExpiresAt = dueAt;
  const impulse: ImpulseWrite = Object.freeze({ operation: "CREATE", id: command.id, userId: command.userId, categoryId: command.categoryId, state: nextState, amount, version: 0, extensionCount: 0, dueAt, decisionExpiresAt, item: command.item, reason: command.reason });
  return commandResult(impulse, command.idempotencyKey, "impulse.created");
}

function transitionCommand(command: z.infer<typeof transitionSchema>, trusted: { readonly ownerId: string; readonly policy: ImpulseCooldownPolicy; readonly categoryIds: readonly string[] }) {
  validateTrusted(command.impulse.userId, command.impulse.categoryId, trusted);
  const amount = parsePositiveExactMoney(command.impulse.amount).raw;
  const now = Date.parse(command.now);
  if (Date.parse(command.dueAt) > now && (command.action === "due_reached" || command.action === "extend_wait")) throw new RangeError("Impulse callback is stale or early");
  if (command.action === "decision_timeout" && (command.decisionExpiresAt === undefined || Date.parse(command.decisionExpiresAt) > now)) throw new RangeError("Impulse callback is stale or early");
  const cooldown = resolveCooldownForAmount(trusted.policy, amount);
  if (command.action === "extend_wait" && command.impulse.extensionCount >= cooldown.maxExtensions) throw new RangeError("Impulse extension limit reached");
  const transition = transitionImpulseState({ state: command.impulse.state, version: command.impulse.version, expectedVersion: command.impulse.version, event: command.action as ImpulseEvent });
  const extension = command.action === "extend_wait" ? command.impulse.extensionCount + 1 : command.impulse.extensionCount;
  const dueAt = command.action === "extend_wait" ? addMinutes(command.now, cooldown.waitMinutes) : command.dueAt;
  const decisionExpiresAt = transition.state === "DECISION" ? addMinutes(command.now, trusted.policy.decisionWindowMinutes) : (command.decisionExpiresAt ?? addMinutes(dueAt, trusted.policy.decisionWindowMinutes));
  const impulse: ImpulseWrite = Object.freeze({ operation: "PATCH", id: command.impulse.id, userId: command.impulse.userId, categoryId: command.impulse.categoryId, state: transition.state, amount, version: transition.version, extensionCount: extension, dueAt, decisionExpiresAt, expectedState: command.impulse.state, expectedVersion: command.impulse.version, ...(transition.state === "BOUGHT" || transition.state === "SKIPPED" || transition.state === "EXPIRED" ? { decidedAt: command.now } : {}) });
  return commandResult(impulse, command.idempotencyKey, `impulse.${command.action}`);
}

function commandResult(impulse: ImpulseWrite, idempotencyKey: string, auditAction: string) {
  const notification = impulse.state === "DECISION" ? { type: "impulse.decision_timeout" as const, dueAt: impulse.decisionExpiresAt } : { type: "impulse.cooldown_due" as const, dueAt: impulse.dueAt };
  const payload = Object.freeze({ state: impulse.state, version: impulse.version, dueAt: impulse.dueAt, decisionExpiresAt: impulse.decisionExpiresAt });
  return Object.freeze({
    impulse,
    audit: { userId: impulse.userId, entityType: "ImpulsePurchase" as const, entityId: impulse.id, action: auditAction, data: { expectedState: impulse.expectedState ?? null, expectedVersion: impulse.expectedVersion ?? null, nextState: impulse.state, nextVersion: impulse.version } },
    outbox: { userId: impulse.userId, type: "impulse.state_changed" as const, aggregateType: "ImpulsePurchase" as const, aggregateId: impulse.id, expectedState: impulse.expectedState ?? "CREATED", idempotencyKey: `${idempotencyKey}:state`, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: `${idempotencyKey}:state` } },
    scheduledNotification: { ...notification, expectedState: impulse.state, expectedVersion: impulse.version, idempotencyKey: `${idempotencyKey}:notification` },
  });
}

function validateTrusted(userId: string, categoryId: string, trusted: { readonly ownerId: string; readonly policy: ImpulseCooldownPolicy; readonly categoryIds: readonly string[] }): void {
  if (userId !== trusted.ownerId || trusted.policy.ownerId !== trusted.ownerId) throw new RangeError("Cross-owner impulse data is not allowed");
  if (!trusted.categoryIds.includes(categoryId)) throw new RangeError("Impulse category is not owned by the user");
}

function addMinutes(value: string, minutes: number): string {
  return new Date(Date.parse(value) + minutes * 60_000).toISOString();
}
