import { z } from "zod";

import { parsePositiveExactMoney, resolveCooldownForAmount, type ImpulseCooldownPolicy, type ImpulseEvent, type ImpulseIntent, type ImpulseState } from "../../domain/impulse";
import { transitionImpulseState } from "./impulse-state-machine";

const id = z.string().uuid();
const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const instant = z.iso.datetime();
const version = z.number().int().nonnegative();
const state = z.enum(["CREATED", "PENDING", "EXTENDED", "DECISION", "BOUGHT", "SKIPPED", "EXPIRED"]);
const intent = z.enum(["NEED", "WANT", "NOT_SURE"]);
const action = z.enum(["due_reached", "buy", "skip", "extend_wait", "decision_timeout"]);
const createSchema = z.object({ userId: id, id, item: z.string().trim().min(1).max(200), reason: z.string().trim().min(1).max(1_000), intent: intent.default("NOT_SURE"), categoryId: id, amount: z.string(), skipOptionalCooldown: z.boolean().optional(), now: instant, idempotencyKey: key }).strict();
const transitionRequestSchema = z.object({ action, id, expectedState: state, expectedVersion: version, idempotencyKey: key }).strict();
const trustedImpulseSchema = z.object({ id, userId: id, categoryId: id, state, amount: z.string(), version, extensionCount: version, dueAt: instant, decisionExpiresAt: instant.optional() }).strip();
const trustedTransitionSchema = z.object({ ownerId: id, policy: z.unknown(), categoryIds: z.array(id), now: instant, impulse: trustedImpulseSchema }).strict();

type CreateImpulse = { readonly operation: "CREATE"; readonly id: string; readonly userId: string; readonly categoryId: string; readonly intent: ImpulseIntent; readonly state: ImpulseState; readonly amount: string; readonly version: 0; readonly extensionCount: 0; readonly dueAt: string; readonly decisionExpiresAt: string; readonly item: string; readonly reason: string };
type ImpulseCas = { readonly operation: "CAS"; readonly id: string; readonly userId: string; readonly expectedState: ImpulseState; readonly expectedVersion: number; readonly nextState: ImpulseState; readonly nextVersion: number; readonly patch: Readonly<Record<string, string | number>> };
type DecisionTimeoutIntent = { readonly operation: "CREATE"; readonly type: "impulse.decision_timeout"; readonly dueAt: string; readonly expectedState: "DECISION"; readonly expectedVersion: number; readonly idempotencyKey: string; readonly data: { readonly userId: string; readonly type: "impulse.decision_timeout"; readonly aggregateType: "ImpulsePurchase"; readonly aggregateId: string; readonly state: "PENDING"; readonly expectedState: "DECISION"; readonly version: number; readonly dueAt: string; readonly idempotencyKey: string; readonly payload: { readonly state: "DECISION"; readonly version: number } } };

type WriteResult = {
  readonly impulse: CreateImpulse | ImpulseCas;
  readonly audit: { readonly userId: string; readonly entityType: "ImpulsePurchase"; readonly entityId: string; readonly action: string; readonly data: Record<string, unknown> };
  readonly outbox: { readonly userId: string; readonly type: "impulse.state_changed"; readonly aggregateType: "ImpulsePurchase"; readonly aggregateId: string; readonly expectedState: ImpulseState; readonly idempotencyKey: string; readonly payload: Record<string, unknown>; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
  readonly scheduledNotification?: { readonly type: "impulse.cooldown_due"; readonly dueAt: string; readonly expectedState: "PENDING" | "EXTENDED"; readonly expectedVersion: number; readonly idempotencyKey: string };
  readonly decisionReady?: { readonly type: "impulse.decision_ready"; readonly expectedState: "DECISION"; readonly expectedVersion: number; readonly idempotencyKey: string };
  readonly scheduledDecisionTimeout?: DecisionTimeoutIntent;
};

/** Returns schema-executable create/CAS descriptors; callers persist impulse, audit, and outbox atomically. */
export function createImpulseWriteCommand(input: unknown, trusted: unknown): WriteResult {
  const create = createSchema.safeParse(input);
  if (create.success) return createCommand(create.data, trusted);
  return transitionCommand(transitionRequestSchema.parse(input), trusted);
}

function createCommand(command: z.infer<typeof createSchema>, rawTrusted: unknown): WriteResult {
  const trusted = parseCreateTrusted(rawTrusted);
  validateTrusted(command.userId, command.categoryId, trusted);
  const amount = parsePositiveExactMoney(command.amount).raw;
  const cooldown = resolveCooldownForAmount(trusted.policy, amount);
  if (cooldown.optional && command.skipOptionalCooldown === undefined) throw new RangeError("optional cooldown requires an explicit choice");
  const nextState: "PENDING" | "DECISION" = cooldown.optional && command.skipOptionalCooldown ? "DECISION" : "PENDING";
  const dueAt = nextState === "PENDING" ? addMinutes(command.now, cooldown.waitMinutes) : command.now;
  const decisionExpiresAt = nextState === "DECISION" ? addMinutes(command.now, trusted.policy.decisionWindowMinutes) : dueAt;
  const impulse: CreateImpulse = Object.freeze({ operation: "CREATE", id: command.id, userId: command.userId, categoryId: command.categoryId, intent: command.intent, state: nextState, amount, version: 0, extensionCount: 0, dueAt, decisionExpiresAt, item: command.item, reason: command.reason });
  return resultForCreate(impulse, command.idempotencyKey);
}

function transitionCommand(request: z.infer<typeof transitionRequestSchema>, rawTrusted: unknown): WriteResult {
  const trusted = parseTransitionTrusted(rawTrusted);
  const impulse = trusted.impulse;
  validateTrusted(impulse.userId, impulse.categoryId, trusted);
  if (request.id !== impulse.id || request.expectedState !== impulse.state || request.expectedVersion !== impulse.version) throw new RangeError("Impulse callback is stale");
  const amount = parsePositiveExactMoney(impulse.amount).raw;
  const now = Date.parse(trusted.now);
  if ((request.action === "due_reached" || request.action === "extend_wait") && Date.parse(impulse.dueAt) > now) throw new RangeError("Impulse callback is stale or early");
  if (request.action === "decision_timeout" && (impulse.decisionExpiresAt === undefined || Date.parse(impulse.decisionExpiresAt) > now)) throw new RangeError("Impulse callback is stale or early");
  const cooldown = resolveCooldownForAmount(trusted.policy, amount);
  if (request.action === "extend_wait" && impulse.extensionCount >= cooldown.maxExtensions) throw new RangeError("Impulse extension limit reached");
  const next = transitionImpulseState({ state: impulse.state, version: impulse.version, expectedVersion: request.expectedVersion, event: request.action as ImpulseEvent });
  const patch = exactPatch(request.action, next.state, impulse, trusted.now, cooldown.waitMinutes, trusted.policy.decisionWindowMinutes);
  const cas: ImpulseCas = Object.freeze({ operation: "CAS", id: impulse.id, userId: impulse.userId, expectedState: request.expectedState, expectedVersion: request.expectedVersion, nextState: next.state, nextVersion: next.version, patch });
  return resultForCas(cas, request.idempotencyKey, request.action);
}

function exactPatch(actionName: z.infer<typeof action>, nextState: ImpulseState, impulse: z.infer<typeof trustedImpulseSchema>, now: string, waitMinutes: number, decisionWindowMinutes: number): Readonly<Record<string, string | number>> {
  const patch: Record<string, string | number> = { state: nextState, version: impulse.version + 1 };
  if (actionName === "extend_wait") {
    patch.extensionCount = impulse.extensionCount + 1;
    patch.dueAt = addMinutes(now, waitMinutes);
  }
  if (nextState === "DECISION") patch.decisionExpiresAt = addMinutes(now, decisionWindowMinutes);
  if (nextState === "BOUGHT" || nextState === "SKIPPED" || nextState === "EXPIRED") patch.decidedAt = now;
  return Object.freeze(patch);
}

function resultForCreate(impulse: CreateImpulse, idempotencyKey: string): WriteResult {
  const outbox = outboxFor(impulse.userId, impulse.id, "CREATED", 0, { state: impulse.state, version: 0 }, idempotencyKey);
  const audit = auditFor(impulse.userId, impulse.id, "impulse.created", "CREATED", 0, impulse.state, 0);
  if (impulse.state === "PENDING") return Object.freeze({ impulse, audit, outbox, scheduledNotification: { type: "impulse.cooldown_due", dueAt: impulse.dueAt, expectedState: "PENDING", expectedVersion: 0, idempotencyKey: `${idempotencyKey}:notification` } });
  return Object.freeze({ impulse, audit, outbox, decisionReady: { type: "impulse.decision_ready", expectedState: "DECISION", expectedVersion: 0, idempotencyKey: `${idempotencyKey}:decision-ready` }, scheduledDecisionTimeout: decisionTimeoutFor(impulse.userId, impulse.id, impulse.decisionExpiresAt, 0, idempotencyKey) });
}

function resultForCas(impulse: ImpulseCas, idempotencyKey: string, actionName: string): WriteResult {
  const outbox = outboxFor(impulse.userId, impulse.id, impulse.expectedState, impulse.expectedVersion, { state: impulse.nextState, version: impulse.nextVersion }, idempotencyKey);
  const audit = auditFor(impulse.userId, impulse.id, `impulse.${actionName}`, impulse.expectedState, impulse.expectedVersion, impulse.nextState, impulse.nextVersion);
  if (impulse.nextState === "PENDING" || impulse.nextState === "EXTENDED") return Object.freeze({ impulse, audit, outbox, scheduledNotification: { type: "impulse.cooldown_due", dueAt: impulse.patch.dueAt as string, expectedState: impulse.nextState, expectedVersion: impulse.nextVersion, idempotencyKey: `${idempotencyKey}:notification` } });
  if (impulse.nextState === "DECISION") return Object.freeze({ impulse, audit, outbox, decisionReady: { type: "impulse.decision_ready", expectedState: "DECISION", expectedVersion: impulse.nextVersion, idempotencyKey: `${idempotencyKey}:decision-ready` }, scheduledDecisionTimeout: decisionTimeoutFor(impulse.userId, impulse.id, impulse.patch.decisionExpiresAt as string, impulse.nextVersion, idempotencyKey) });
  return Object.freeze({ impulse, audit, outbox });
}

function outboxFor(userId: string, aggregateId: string, expectedState: ImpulseState, expectedVersion: number, payload: Record<string, unknown>, idempotencyKey: string): WriteResult["outbox"] {
  return Object.freeze({ userId, type: "impulse.state_changed" as const, aggregateType: "ImpulsePurchase" as const, aggregateId, expectedState, idempotencyKey: `${idempotencyKey}:state`, payload, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: `${idempotencyKey}:state` } });
}

function auditFor(userId: string, entityId: string, actionName: string, expectedState: ImpulseState, expectedVersion: number, nextState: ImpulseState, nextVersion: number): WriteResult["audit"] {
  return Object.freeze({ userId, entityType: "ImpulsePurchase", entityId, action: actionName, data: { expectedState, expectedVersion, nextState, nextVersion } });
}

function decisionTimeoutFor(userId: string, aggregateId: string, dueAt: string, expectedVersion: number, idempotencyKey: string): DecisionTimeoutIntent {
  const key = `${idempotencyKey}:decision-timeout`;
  const data: DecisionTimeoutIntent["data"] = { userId, type: "impulse.decision_timeout", aggregateType: "ImpulsePurchase", aggregateId, state: "PENDING", expectedState: "DECISION", version: expectedVersion, dueAt, idempotencyKey: key, payload: { state: "DECISION", version: expectedVersion } };
  return Object.freeze({
    operation: "CREATE",
    type: "impulse.decision_timeout",
    dueAt,
    expectedState: "DECISION",
    expectedVersion,
    idempotencyKey: key,
    data,
  });
}

function parseCreateTrusted(input: unknown): { readonly ownerId: string; readonly policy: ImpulseCooldownPolicy; readonly categoryIds: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new TypeError("Trusted impulse context is required");
  const raw = input as { ownerId?: unknown; policy?: unknown; categoryIds?: unknown };
  if (typeof raw.ownerId !== "string" || !Array.isArray(raw.categoryIds)) throw new TypeError("Trusted impulse context is invalid");
  return { ownerId: raw.ownerId, policy: raw.policy as ImpulseCooldownPolicy, categoryIds: raw.categoryIds as readonly string[] };
}

function parseTransitionTrusted(input: unknown): { readonly ownerId: string; readonly policy: ImpulseCooldownPolicy; readonly categoryIds: readonly string[]; readonly now: string; readonly impulse: z.infer<typeof trustedImpulseSchema> } {
  const trusted = trustedTransitionSchema.parse(input);
  return { ...trusted, policy: trusted.policy as ImpulseCooldownPolicy };
}

function validateTrusted(userId: string, categoryId: string, trusted: { readonly ownerId: string; readonly policy: ImpulseCooldownPolicy; readonly categoryIds: readonly string[] }): void {
  if (userId !== trusted.ownerId || trusted.policy.ownerId !== trusted.ownerId) throw new RangeError("Cross-owner impulse data is not allowed");
  if (!trusted.categoryIds.includes(categoryId)) throw new RangeError("Impulse category is not owned by the user");
}

function addMinutes(value: string, minutes: number): string {
  return new Date(Date.parse(value) + minutes * 60_000).toISOString();
}
