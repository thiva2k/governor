import "server-only";

import { getPrisma } from "../prisma";
import { createImpulseWriteCommand } from "../app/impulse/impulse-service";
import { parseImpulseCooldownPolicy } from "../domain/impulse";

export const IMPULSE_JOB_TYPES = ["impulse.cooldown_due", "impulse.decision_timeout"] as const;
export type ImpulseJobType = (typeof IMPULSE_JOB_TYPES)[number];

const TERMINAL_OUTBOX_STATES = new Set(["DISPATCHED", "STALE", "DEAD_LETTER"]);
const IMPULSE_STATES = new Set(["CREATED", "PENDING", "EXTENDED", "DECISION", "BOUGHT", "SKIPPED", "EXPIRED"]);

type Clock = { readonly now: () => Date };
type MutationResult = { readonly count: number };

type OutboxEvent = {
  readonly id: string;
  readonly userId: string | null;
  readonly type: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly state: string;
  readonly expectedState: string | null;
  readonly version: number;
  readonly dueAt: Date | null;
  readonly idempotencyKey: string;
  readonly payload: unknown;
};

type Impulse = {
  readonly id: string;
  readonly userId: string;
  readonly categoryId: string | null;
  readonly state: string;
  readonly amount: { toFixed: (digits: number) => string } | string;
  readonly version: number;
  readonly extensionCount: number;
  readonly dueAt: Date;
  readonly decisionExpiresAt: Date | null;
};

type JobTransaction = {
  readonly outboxEvent: {
    findUnique: (args: unknown) => Promise<OutboxEvent | null>;
    findMany: (args: unknown) => Promise<ReadonlyArray<{ readonly id: string }>>;
    updateMany: (args: unknown) => Promise<MutationResult>;
    create: (args: unknown) => Promise<unknown>;
  };
  readonly impulsePurchase: {
    findFirst: (args: unknown) => Promise<Impulse | null>;
    updateMany: (args: unknown) => Promise<MutationResult>;
  };
  readonly userSettings: {
    findUnique: (args: unknown) => Promise<{ readonly cooldownRules: unknown; readonly version: number } | null>;
  };
  readonly category: {
    findMany: (args: unknown) => Promise<ReadonlyArray<{ readonly id: string }>>;
  };
  readonly auditLog: { create: (args: unknown) => Promise<unknown> };
};

type JobPrisma = JobTransaction & {
  $transaction: <T>(callback: (tx: JobTransaction) => Promise<T>) => Promise<T>;
};

export type ImpulseJobCallbackInput = { readonly outboxEventId: string };
export type ImpulseJobStatus = "APPLIED" | "STALE" | "EARLY" | "IDEMPOTENT";
export type ImpulseJobResult = {
  readonly status: ImpulseJobStatus;
  readonly outboxEventId: string;
  readonly reason?: string;
};
export type ImpulseReconcileResult = {
  readonly total: number;
  readonly processed: number;
  readonly stale: number;
  readonly early: number;
  readonly noop: number;
  readonly failed: number;
  /** Backwards-compatible name used by the first RED boundary test. */
  readonly applied: number;
};

export function parseImpulseJobCallbackInput(input: unknown): ImpulseJobCallbackInput {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new TypeError("Impulse job callback must be an object");
  const keys = Object.keys(input);
  if (keys.length !== 1 || keys[0] !== "outboxEventId") throw new TypeError("Impulse job callback contains unsupported fields");
  const outboxEventId = (input as { outboxEventId?: unknown }).outboxEventId;
  if (typeof outboxEventId !== "string" || !UUID.test(outboxEventId)) throw new TypeError("outboxEventId must be a UUID");
  return Object.freeze({ outboxEventId });
}

export function createImpulseJobService(prisma: JobPrisma = getPrisma() as unknown as JobPrisma, clock: Clock = { now: () => new Date() }) {
  const process = async (rawInput: unknown): Promise<ImpulseJobResult> => {
    const input = parseImpulseJobCallbackInput(rawInput);
    try {
      return await prisma.$transaction((tx) => processInTransaction(tx, input.outboxEventId, clock.now()));
    } catch (error) {
      // A duplicate may lose the claim CAS while another transaction commits the
      // same job. The failed transaction has rolled back; re-read only the
      // terminal/claimed marker outside it before deciding whether to suppress
      // the duplicate or propagate a genuine stale/CAS failure.
      const winner = await prisma.outboxEvent.findUnique({ where: { id: input.outboxEventId }, select: { id: true, state: true, version: true } });
      if (winner !== null && winner.state !== "PENDING" && winner.version > 0) return result("IDEMPOTENT", winner.id, "claim_won_elsewhere");
      throw error;
    }
  };

  const reconcile = async (options: { readonly limit?: number } = {}): Promise<ImpulseReconcileResult> => {
    const now = clock.now();
    const limit = boundedLimit(options.limit);
    const rows = await prisma.outboxEvent.findMany({
      where: { state: "PENDING", type: { in: [...IMPULSE_JOB_TYPES] }, aggregateType: "ImpulsePurchase", dueAt: { lte: now } },
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true },
    });
    const counts = { total: rows.length, processed: 0, stale: 0, early: 0, noop: 0, failed: 0 };
    for (const row of rows) {
      try {
        const result = await process({ outboxEventId: row.id });
        if (result.status === "APPLIED") counts.processed += 1;
        else if (result.status === "STALE") counts.stale += 1;
        else if (result.status === "EARLY") counts.early += 1;
        else counts.noop += 1;
      } catch {
        counts.failed += 1;
      }
    }
    return Object.freeze({ ...counts, applied: counts.processed });
  };

  return Object.freeze({ process, processJob: process, processOne: process, reconcile });
}

async function processInTransaction(tx: JobTransaction, outboxEventId: string, now: Date): Promise<ImpulseJobResult> {
  const job = await tx.outboxEvent.findUnique({
    where: { id: outboxEventId },
    select: { id: true, userId: true, type: true, aggregateType: true, aggregateId: true, state: true, expectedState: true, version: true, dueAt: true, idempotencyKey: true, payload: true },
  });
  if (job === null) return result("IDEMPOTENT", outboxEventId, "missing_job");
  if (TERMINAL_OUTBOX_STATES.has(job.state) || job.state !== "PENDING") return result("IDEMPOTENT", job.id, "terminal_or_claimed");

  const expected = expectedJob(job);
  if (!expected || job.userId === null || job.aggregateType !== "ImpulsePurchase" || job.dueAt === null) {
    await markStale(tx, job, now);
    return result("STALE", job.id, "unsupported_or_invalid_job");
  }
  if (job.dueAt.getTime() > now.getTime()) return result("EARLY", job.id, "due_at_not_reached");

  const impulse = await tx.impulsePurchase.findFirst({
    where: { id: job.aggregateId, userId: job.userId },
    select: { id: true, userId: true, categoryId: true, state: true, amount: true, version: true, extensionCount: true, dueAt: true, decisionExpiresAt: true },
  });
  const [settings, categories] = await Promise.all([
    tx.userSettings.findUnique({ where: { userId: job.userId }, select: { cooldownRules: true, version: true } }),
    tx.category.findMany({ where: { userId: job.userId, isArchived: false }, select: { id: true } }),
  ]);

  if (impulse === null || impulse.categoryId === null || !IMPULSE_STATES.has(impulse.state) || !expectedStatesMatch(job, expected, impulse) || settings === null || !categories.some((category) => category.id === impulse.categoryId)) {
    await markStale(tx, job, now);
    return result("STALE", job.id, "trusted_snapshot_mismatch");
  }

  let policy;
  try {
    policy = parseImpulseCooldownPolicy({ ownerId: job.userId, version: settings.version, cooldownRules: settings.cooldownRules });
  } catch {
    await markStale(tx, job, now);
    return result("STALE", job.id, "invalid_policy");
  }

  const claimedVersion = job.version + 1;
  const claim = await tx.outboxEvent.updateMany({ where: { id: job.id, state: "PENDING", version: job.version }, data: { state: "PROCESSING", version: { increment: 1 } } });
  assertCas(claim, "outbox claim");

  const command = createImpulseWriteCommand(
    { id: impulse.id, action: expected.action, expectedState: expected.expectedState, expectedVersion: expected.expectedVersion, idempotencyKey: job.idempotencyKey ?? `impulse-job:${job.id}` },
    { ownerId: job.userId, policy, categoryIds: categories.map((category) => category.id), now: now.toISOString(), impulse: impulseSnapshot(impulse) },
  );
  if (command.impulse.operation !== "CAS") throw new TypeError("Impulse job transition command was expected");
  const updated = await tx.impulsePurchase.updateMany({ where: { id: command.impulse.id, userId: command.impulse.userId, state: command.impulse.expectedState, version: command.impulse.expectedVersion }, data: command.impulse.patch });
  assertCas(updated, "impulse transition");

  await tx.auditLog.create({ data: { userId: command.audit.userId, entityType: command.audit.entityType, entityId: command.audit.entityId, action: command.audit.action, data: command.audit.data } });
  await tx.outboxEvent.create({ data: { userId: command.outbox.userId, type: command.outbox.type, aggregateType: command.outbox.aggregateType, aggregateId: command.outbox.aggregateId, expectedState: command.outbox.expectedState, idempotencyKey: command.outbox.idempotencyKey, payload: command.outbox.payload } });
  if (command.scheduledDecisionTimeout !== undefined) {
    const timeout = command.scheduledDecisionTimeout;
    await tx.outboxEvent.create({ data: { userId: timeout.data.userId, type: timeout.type, aggregateType: timeout.data.aggregateType, aggregateId: timeout.data.aggregateId, expectedState: timeout.expectedState, dueAt: new Date(timeout.dueAt), idempotencyKey: timeout.idempotencyKey, payload: timeout.data.payload } });
  }

  const dispatched = await tx.outboxEvent.updateMany({ where: { id: job.id, state: "PROCESSING", version: claimedVersion }, data: { state: "DISPATCHED", version: { increment: 1 }, processedAt: now } });
  assertCas(dispatched, "outbox dispatch");
  return result("APPLIED", job.id);
}

function expectedJob(job: OutboxEvent): { readonly action: "due_reached" | "decision_timeout"; readonly expectedState: "PENDING" | "EXTENDED" | "DECISION"; readonly expectedVersion: number } | null {
  if (job.type !== "impulse.cooldown_due" && job.type !== "impulse.decision_timeout") return null;
  const payload = isRecord(job.payload) ? job.payload : {};
  const expectedVersion = payload.expectedVersion ?? payload.version;
  if (!Number.isInteger(expectedVersion) || (expectedVersion as number) < 0 || !Number.isInteger(job.version) || job.version < 0) return null;
  const expectedState = job.expectedState ?? (typeof payload.state === "string" ? payload.state : undefined);
  if (job.type === "impulse.cooldown_due" && expectedState !== "PENDING" && expectedState !== "EXTENDED") return null;
  if (job.type === "impulse.decision_timeout" && expectedState !== "DECISION") return null;
  return { action: job.type === "impulse.cooldown_due" ? "due_reached" : "decision_timeout", expectedState: expectedState as "PENDING" | "EXTENDED" | "DECISION", expectedVersion: expectedVersion as number };
}

function expectedStatesMatch(job: OutboxEvent, expected: NonNullable<ReturnType<typeof expectedJob>>, impulse: Impulse): boolean {
  return impulse.state === expected.expectedState && impulse.version === expected.expectedVersion && (job.expectedState === null || job.expectedState === expected.expectedState);
}

async function markStale(tx: JobTransaction, job: OutboxEvent, now: Date): Promise<void> {
  const update = await tx.outboxEvent.updateMany({ where: { id: job.id, state: "PENDING", version: job.version }, data: { state: "STALE", version: { increment: 1 }, processedAt: now } });
  assertCas(update, "outbox stale transition");
}

function impulseSnapshot(impulse: Impulse) {
  return { id: impulse.id, userId: impulse.userId, categoryId: impulse.categoryId as string, state: impulse.state, amount: typeof impulse.amount === "string" ? impulse.amount : impulse.amount.toFixed(2), version: impulse.version, extensionCount: impulse.extensionCount, dueAt: impulse.dueAt.toISOString(), ...(impulse.decisionExpiresAt === null ? {} : { decisionExpiresAt: impulse.decisionExpiresAt.toISOString() }) };
}

function assertCas(update: MutationResult, operation: string): void {
  if (update.count !== 1) throw new Error(`Impulse job ${operation} CAS failed`);
}

function result(status: ImpulseJobStatus, outboxEventId: string, reason?: string): ImpulseJobResult {
  return reason === undefined ? { status, outboxEventId } : { status, outboxEventId, reason };
}

function boundedLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return 25;
  return Math.min(50, Math.max(1, Math.trunc(limit)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
