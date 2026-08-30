import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  IMPULSE_JOB_TYPES,
  createImpulseJobService,
  parseImpulseJobCallbackInput,
} from "../../../src/lib/jobs/impulse-jobs";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  impulse: "22222222-2222-4222-8222-222222222222",
  outbox: "33333333-3333-4333-8333-333333333333",
  category: "55555555-5555-4555-8555-555555555555",
} as const;

describe("durable impulse job boundary", () => {
  it("accepts only an outbox UUID and no caller-trusted state", () => {
    expect(parseImpulseJobCallbackInput({ outboxEventId: ids.outbox })).toEqual({ outboxEventId: ids.outbox });
    expect(() => parseImpulseJobCallbackInput({ outboxEventId: ids.outbox, userId: ids.owner })).toThrow();
    expect(() => parseImpulseJobCallbackInput({ outboxEventId: "not-a-uuid" })).toThrow();
  });

  it("declares only the two persisted impulse job types", () => {
    expect(IMPULSE_JOB_TYPES).toEqual(["impulse.cooldown_due", "impulse.decision_timeout"]);
  });

  it("bounds reconciliation to fifty due rows in deterministic order", async () => {
    const findMany = async (query: unknown) => {
      expect(query).toEqual(expect.objectContaining({
        where: expect.objectContaining({
          state: "PENDING",
          type: { in: [...IMPULSE_JOB_TYPES] },
          dueAt: { lte: new Date("2026-08-30T12:00:00.000Z") },
        }),
        orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        take: 50,
      }));
      return [];
    };
    const service = createImpulseJobService({
      $transaction: async () => "IDEMPOTENT",
      outboxEvent: { findMany },
    } as never, { now: () => new Date("2026-08-30T12:00:00.000Z") });

    await expect(service.reconcile({ limit: 500 })).resolves.toMatchObject({
      total: 0,
      applied: 0,
    });
  });

  it("runs the persisted two-stage flow and is idempotent on duplicate delivery", async () => {
    const db = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: null },
      jobs: [{ id: ids.outbox, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T10:00:00.000Z"), idempotencyKey: "cooldown-job", payload: { expectedVersion: 0 } }],
    });
    let currentTime = at("2026-08-30T12:00:00.000Z");
    const service = createImpulseJobService(db.client(), { now: () => currentTime });

    await expect(service.process({ outboxEventId: ids.outbox })).resolves.toMatchObject({ status: "APPLIED" });
    expect(db.impulse.state).toBe("DECISION");
    expect(db.impulse.version).toBe(1);
    expect(db.jobs.find((job) => job.type === "impulse.decision_timeout")).toMatchObject({ expectedState: "DECISION", payload: { state: "DECISION", version: 1 } });
    await expect(service.process({ outboxEventId: ids.outbox })).resolves.toMatchObject({ status: "IDEMPOTENT" });

    const timeout = db.jobs.find((job) => job.type === "impulse.decision_timeout");
    expect(timeout).toBeDefined();
    currentTime = at("2026-09-01T00:00:00.000Z");
    await expect(service.process({ outboxEventId: timeout!.id })).resolves.toMatchObject({ status: "APPLIED" });
    expect(db.impulse).toMatchObject({ state: "EXPIRED", version: 2 });
  });

  it("leaves early jobs pending and marks state/version mismatches stale", async () => {
    const early = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T12:30:00.000Z"), decisionExpiresAt: null },
      jobs: [{ id: ids.outbox, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T12:30:00.000Z"), idempotencyKey: "early-job", payload: { expectedVersion: 0 } }],
    });
    const service = createImpulseJobService(early.client(), { now: () => at("2026-08-30T12:00:00.000Z") });
    await expect(service.process({ outboxEventId: ids.outbox })).resolves.toMatchObject({ status: "EARLY" });
    expect(early.jobs[0]).toMatchObject({ state: "PENDING", version: 0 });
    expect(early.impulse.state).toBe("PENDING");

    const stale = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "DECISION", amount: "100.00", version: 4, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: at("2026-08-30T11:30:00.000Z") },
      jobs: [{ id: ids.outbox, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T10:00:00.000Z"), idempotencyKey: "stale-job", payload: { expectedVersion: 0 } }],
    });
    await expect(createImpulseJobService(stale.client(), { now: () => at("2026-08-30T12:00:00.000Z") }).process({ outboxEventId: ids.outbox })).resolves.toMatchObject({ status: "STALE" });
    expect(stale.impulse).toMatchObject({ state: "DECISION", version: 4 });
    expect(stale.jobs[0]).toMatchObject({ state: "STALE", version: 1 });
  });

  it("marks unsupported and terminal jobs without mutating the impulse", async () => {
    const db = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: null },
      jobs: [
        { id: ids.outbox, userId: ids.owner, type: "other.event", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T10:00:00.000Z"), idempotencyKey: "unsupported-job", payload: { expectedVersion: 0 } },
        { id: "44444444-4444-4444-8444-444444444444", userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "DISPATCHED", expectedState: "PENDING", version: 8, dueAt: at("2026-08-30T10:00:00.000Z"), idempotencyKey: "terminal-job", payload: { expectedVersion: 0 } },
      ],
    });
    const service = createImpulseJobService(db.client(), { now: () => at("2026-08-30T12:00:00.000Z") });
    await expect(service.process({ outboxEventId: ids.outbox })).resolves.toMatchObject({ status: "STALE" });
    await expect(service.process({ outboxEventId: "44444444-4444-4444-8444-444444444444" })).resolves.toMatchObject({ status: "IDEMPOTENT" });
    expect(db.impulse).toMatchObject({ state: "PENDING", version: 0 });
  });

  it("fails and rolls back all writes when the impulse CAS loses a race", async () => {
    const db = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: null },
      jobs: [{ id: ids.outbox, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T10:00:00.000Z"), idempotencyKey: "cas-job", payload: { expectedVersion: 0 } }],
      failImpulseCas: true,
    });
    const service = createImpulseJobService(db.client(), { now: () => at("2026-08-30T12:00:00.000Z") });
    await expect(service.process({ outboxEventId: ids.outbox })).rejects.toThrow(/CAS failed/);
    expect(db.impulse).toMatchObject({ state: "PENDING", version: 0 });
    expect(db.jobs[0]).toMatchObject({ state: "PENDING", version: 0 });
    expect(db.audit).toHaveLength(0);
  });

  it("reconciles a bounded deterministic due batch and returns safe counts", async () => {
    const calls: string[] = [];
    const db = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: null },
      jobs: [
        { id: ids.outbox, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T10:00:00.000Z"), createdAt: at("2026-08-30T09:00:00.000Z"), idempotencyKey: "reconcile-a", payload: { expectedVersion: 0 } },
      ],
    });
    const client = db.client();
    const originalFindMany = client.outboxEvent.findMany;
    client.outboxEvent.findMany = async (query: unknown) => { calls.push(JSON.stringify(query)); return originalFindMany(query); };
    const result = await createImpulseJobService(client, { now: () => at("2026-08-30T12:00:00.000Z") }).reconcile({ limit: 500 });
    expect(result).toMatchObject({ total: 1, processed: 1, applied: 1, stale: 0, early: 0, noop: 0, failed: 0 });
    expect(calls[0]).toContain('"take":50');
    expect(calls[0]).toContain('"createdAt":"asc"');
  });

  it("selects only supported aggregates and orders every tie-breaker before applying the limit", async () => {
    const second = "66666666-6666-4666-8666-666666666666";
    const third = "77777777-7777-4777-8777-777777777777";
    const db = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: null },
      jobs: [
        { id: third, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: third, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T09:00:00.000Z"), createdAt: at("2026-08-30T09:02:00.000Z"), idempotencyKey: "reconcile-c", payload: { expectedVersion: 0 } },
        { id: ids.outbox, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "NotImpulse", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T08:00:00.000Z"), createdAt: at("2026-08-30T08:00:00.000Z"), idempotencyKey: "reconcile-unsupported", payload: { expectedVersion: 0 } },
        { id: second, userId: ids.owner, type: "impulse.decision_timeout", aggregateType: "ImpulsePurchase", aggregateId: second, state: "PENDING", expectedState: "DECISION", version: 0, dueAt: at("2026-08-30T09:00:00.000Z"), createdAt: at("2026-08-30T09:01:00.000Z"), idempotencyKey: "reconcile-b", payload: { expectedVersion: 0 } },
      ],
    });
    const result = await createImpulseJobService(db.client(), { now: () => at("2026-08-30T12:00:00.000Z") }).reconcile({ limit: 2 });
    expect(result).toMatchObject({ total: 2, stale: 2, processed: 0, failed: 0 });
    expect(db.jobs.find((job) => job.id === ids.outbox)?.state).toBe("PENDING");
    expect(db.jobs.find((job) => job.id === second)?.state).toBe("STALE");
    expect(db.jobs.find((job) => job.id === third)?.state).toBe("STALE");
  });

  it("never resolves an aggregate through a different owner", async () => {
    const db = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: null },
      jobs: [{ id: ids.outbox, userId: "88888888-8888-4888-8888-888888888888", type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T10:00:00.000Z"), idempotencyKey: "wrong-owner", payload: { expectedVersion: 0 } }],
    });
    await expect(createImpulseJobService(db.client(), { now: () => at("2026-08-30T12:00:00.000Z") }).process({ outboxEventId: ids.outbox })).resolves.toMatchObject({ status: "STALE" });
    expect(db.impulse.state).toBe("PENDING");
  });

  it("turns a lost concurrent claim into a duplicate no-op after rollback", async () => {
    const db = new ImpulseFake({
      impulse: { id: ids.impulse, userId: ids.owner, categoryId: ids.category, state: "PENDING", amount: "100.00", version: 0, extensionCount: 0, dueAt: at("2026-08-30T11:00:00.000Z"), decisionExpiresAt: null },
      jobs: [{ id: ids.outbox, userId: ids.owner, type: "impulse.cooldown_due", aggregateType: "ImpulsePurchase", aggregateId: ids.impulse, state: "PENDING", expectedState: "PENDING", version: 0, dueAt: at("2026-08-30T10:00:00.000Z"), idempotencyKey: "racing-job", payload: { expectedVersion: 0 } }],
      claimRace: true,
    });
    const service = createImpulseJobService(db.client(), { now: () => at("2026-08-30T12:00:00.000Z") });
    await expect(service.process({ outboxEventId: ids.outbox })).resolves.toMatchObject({ status: "IDEMPOTENT" });
    expect(db.jobs[0]).toMatchObject({ state: "DISPATCHED", version: 2 });
    expect(db.impulse).toMatchObject({ state: "PENDING", version: 0 });
  });
});

type FakeJob = {
  id: string;
  userId: string | null;
  type: string;
  aggregateType: string;
  aggregateId: string;
  state: string;
  expectedState: string | null;
  version: number;
  dueAt: Date | null;
  createdAt?: Date;
  idempotencyKey: string;
  payload: unknown;
};

type FakeImpulse = { id: string; userId: string; categoryId: string | null; state: string; amount: string; version: number; extensionCount: number; dueAt: Date; decisionExpiresAt: Date | null };

class ImpulseFake {
  readonly jobs: FakeJob[];
  readonly impulse: FakeImpulse;
  readonly audit: unknown[] = [];
  readonly categories = [{ id: ids.category, userId: ids.owner, isArchived: false }];
  readonly settings = { version: 1, cooldownRules: [{ minAmount: "0.00", maxAmount: null, waitMinutes: 30, maxExtensions: 0, optional: false }] };
  readonly failImpulseCas: boolean;
  readonly claimRace: boolean;
  raceWinner = false;

  constructor(input: { impulse: FakeImpulse; jobs: FakeJob[]; failImpulseCas?: boolean; claimRace?: boolean }) {
    this.impulse = input.impulse;
    this.jobs = input.jobs;
    this.failImpulseCas = input.failImpulseCas ?? false;
    this.claimRace = input.claimRace ?? false;
  }

  client() {
    const fake = this;
    const client = {
      $transaction: async <T>(callback: (tx: any) => Promise<T>) => {
        const jobs = structuredClone(fake.jobs);
        const impulse = structuredClone(fake.impulse);
        const auditLength = fake.audit.length;
        try { return await callback(client as any); } catch (error) {
          fake.jobs.splice(0, fake.jobs.length, ...jobs);
          Object.assign(fake.impulse, impulse);
          fake.audit.splice(auditLength);
          if (fake.raceWinner) {
            const winner = fake.jobs.find((job) => job.id === ids.outbox);
            if (winner) Object.assign(winner, { state: "DISPATCHED", version: 2 });
            fake.raceWinner = false;
          }
          throw error;
        }
      },
      outboxEvent: {
        findUnique: async ({ where }: any) => fake.jobs.find((job) => job.id === where.id) ?? null,
        findMany: async ({ where, orderBy, take }: any) => fake.jobs
          .filter(() => JSON.stringify(orderBy) === JSON.stringify([{ dueAt: "asc" }, { createdAt: "asc" }, { id: "asc" }]))
          .filter((job) => job.state === where.state && where.type.in.includes(job.type) && job.aggregateType === where.aggregateType && job.dueAt !== null && job.dueAt.getTime() <= where.dueAt.lte.getTime())
          .sort((left, right) => left.dueAt!.getTime() - right.dueAt!.getTime() || ((left.createdAt?.getTime() ?? 0) - (right.createdAt?.getTime() ?? 0)) || left.id.localeCompare(right.id))
          .slice(0, take),
        updateMany: async ({ where, data }: any) => {
          const job = fake.jobs.find((candidate) => candidate.id === where.id && candidate.state === where.state && candidate.version === where.version);
          if (!job) return { count: 0 };
          if (fake.claimRace && where.state === "PENDING") {
            job.state = "DISPATCHED";
            job.version += 2;
            fake.raceWinner = true;
            return { count: 0 };
          }
          const nextVersion = job.version + (data.version?.increment ?? 0);
          Object.assign(job, data, { version: nextVersion });
          return { count: 1 };
        },
        create: async ({ data }: any) => { fake.jobs.push({ ...data, id: data.id ?? crypto.randomUUID(), state: "PENDING", version: 0, createdAt: new Date() }); return data; },
      },
      impulsePurchase: {
        findFirst: async ({ where }: any) => fake.impulse.id === where.id && fake.impulse.userId === where.userId ? fake.impulse : null,
        updateMany: async ({ where, data }: any) => {
          if (fake.failImpulseCas || fake.impulse.id !== where.id || fake.impulse.userId !== where.userId || fake.impulse.state !== where.state || fake.impulse.version !== where.version) return { count: 0 };
          Object.assign(fake.impulse, { ...data, ...(typeof data.decisionExpiresAt === "string" ? { decisionExpiresAt: new Date(data.decisionExpiresAt) } : {}), ...(typeof data.dueAt === "string" ? { dueAt: new Date(data.dueAt) } : {}) });
          return { count: 1 };
        },
      },
      userSettings: { findUnique: async ({ where }: any) => where.userId === ids.owner ? fake.settings : null },
      category: { findMany: async ({ where }: any) => fake.categories.filter((category) => category.userId === where.userId && category.isArchived === where.isArchived) },
      auditLog: { create: async ({ data }: any) => { fake.audit.push(data); return data; } },
    };
    return client;
  }
}

function at(value: string): Date { return new Date(value); }
