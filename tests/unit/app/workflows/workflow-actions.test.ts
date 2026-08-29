import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../src/lib/policy/server-action-auth.ts", () => ({
  authorizeSessionOwner: vi.fn(),
}));
vi.mock("../../../../src/lib/prisma.ts", () => ({ getPrisma: vi.fn() }));

import {
  confirmPaydayAllocationsAction,
  createImpulseAction,
  editPaydayAllocationsAction,
  advancePaydayCycleAction,
  proposePaydayAction,
  recordRecurringOccurrenceAction,
  submitDailyCheckinAction,
  updateBudgetLimitAction,
} from "../../../../src/app/(app)/workflows/actions";
import { createWorkflowMutationService } from "../../../../src/lib/workflows/workflow-mutation-service";

const owner = "11111111-2222-4333-8444-aaaaaaaaaaaa";
const ids = {
  budget: "22222222-2222-4222-8222-bbbbbbbbbbbb",
  impulse: "33333333-3333-4333-8333-cccccccccccc",
  category: "44444444-4444-4444-8444-dddddddddddd",
  goal: "55555555-5555-4555-8555-eeeeeeeeeeee",
  milestone: "66666666-6666-4666-8666-ffffffffffff",
  cycle: "77777777-7777-4777-8777-aaaaaaaaaaaa",
  occurrence: "88888888-8888-4888-8888-bbbbbbbbbbbb",
} as const;

function formData(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

describe("Task 16 financial workflow actions", () => {
  it("fails closed before an adapter is reached when a form has no authenticated owner", async () => {
    const workflows = { updateBudgetLimit: vi.fn() };

    await expect(
      updateBudgetLimitAction(
        formData({ budgetId: ids.budget, limitAmount: "2500.00", expectedVersion: "0", idempotencyKey: "budget-limit-1" }),
        { authOwner: async () => null, workflows },
      ),
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    expect(workflows.updateBudgetLimit).not.toHaveBeenCalled();
  });

  it("rejects malformed user input before an impulse or daily check-in write", async () => {
    const workflows = { createImpulse: vi.fn(), submitDailyCheckin: vi.fn() };
    const deps = { authOwner: async () => owner, workflows, revalidate: vi.fn() };

    await expect(
      createImpulseAction(
        formData({ item: "Headphones", amount: "2500", reason: "Replacement", categoryId: ids.category, cooldownChoice: "WAIT", idempotencyKey: "impulse-1" }),
        deps,
      ),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    await expect(
      submitDailyCheckinAction(formData({ followedPlan: "NO", idempotencyKey: "checkin-1" }), deps),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(workflows.createImpulse).not.toHaveBeenCalled();
    expect(workflows.submitDailyCheckin).not.toHaveBeenCalled();
  });

  it("passes an explicit need, want, or not-sure impulse intent separately from category", async () => {
    const workflows = { createImpulse: vi.fn().mockResolvedValue("APPLIED") };

    await createImpulseAction(
      formData({
        item: "Desk lamp",
        amount: "1200.00",
        reason: "The old one broke",
        categoryId: ids.category,
        intent: "NEED",
        cooldownChoice: "WAIT",
        idempotencyKey: "impulse-intent-1",
      }),
      { authOwner: async () => owner, workflows, revalidate: vi.fn() },
    );

    expect(workflows.createImpulse).toHaveBeenCalledWith(expect.objectContaining({
      categoryId: ids.category,
      intent: "NEED",
    }));
  });

  it("rejects an unknown impulse intent before the workflow adapter", async () => {
    const workflows = { createImpulse: vi.fn() };

    await expect(createImpulseAction(formData({
      item: "Desk lamp", amount: "1200.00", reason: "The old one broke", categoryId: ids.category,
      intent: "MAYBE", cooldownChoice: "WAIT", idempotencyKey: "impulse-intent-2",
    }), { authOwner: async () => owner, workflows })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(workflows.createImpulse).not.toHaveBeenCalled();
  });

  it("maps a stale occurrence CAS to a factual conflict", async () => {
    const workflows = { recordRecurringOccurrence: vi.fn().mockRejectedValue(new RangeError("stale occurrence")) };

    await expect(
      recordRecurringOccurrenceAction(
        formData({ occurrenceId: ids.occurrence, expectedVersion: "4", event: "record_paid", paymentAmount: "1200.00", idempotencyKey: "occurrence-4" }),
        { authOwner: async () => owner, workflows },
      ),
    ).rejects.toMatchObject({ status: 409, code: "VERSION_MISMATCH" });
  });

  it("passes only the authenticated owner, explicit confirmation fields, and idempotency keys to every supported workflow", async () => {
    const workflows = {
      proposePayday: vi.fn().mockResolvedValue("APPLIED"),
      confirmPaydayAllocations: vi.fn().mockResolvedValue("APPLIED"),
      editPaydayAllocations: vi.fn().mockResolvedValue("APPLIED"),
      advancePaydayCycle: vi.fn().mockResolvedValue("APPLIED"),
      updateBudgetLimit: vi.fn().mockResolvedValue("APPLIED"),
      submitDailyCheckin: vi.fn().mockResolvedValue("IDEMPOTENT"),
    };
    const deps = { authOwner: async () => owner, workflows, revalidate: vi.fn() };

    await proposePaydayAction(
      formData({ incomeAmount: "80000.00", paydayDate: "2026-08-29", endDate: "2026-09-28", idempotencyKey: "payday-proposal-1" }),
      deps,
    );
    await confirmPaydayAllocationsAction(
      formData({ cycleId: ids.cycle, expectedVersion: "2", idempotencyKey: "payday-confirm-1" }),
      deps,
    );
    await editPaydayAllocationsAction(
      formData({ cycleId: ids.cycle, expectedVersion: "2", allocationCount: "2", "allocationName:0": "Rent", "allocationAmount:0": "30000.00", "allocationReserved:0": "true", "allocationName:1": "Food", "allocationAmount:1": "10000.00", "allocationReserved:1": "false", idempotencyKey: "payday-edit-1" }),
      deps,
    );
    await advancePaydayCycleAction(
      formData({ cycleId: ids.cycle, expectedVersion: "3", event: "allocation_posted", idempotencyKey: "payday-posted-1" }),
      deps,
    );
    await updateBudgetLimitAction(
      formData({ budgetId: ids.budget, limitAmount: "2500.00", expectedVersion: "7", idempotencyKey: "budget-limit-7" }),
      deps,
    );
    await submitDailyCheckinAction(
      formData({ followedPlan: "NO", reason: "UNEXPECTED_EXPENSE", notes: "Repair", idempotencyKey: "checkin-idempotent" }),
      deps,
    );

    expect(workflows.proposePayday).toHaveBeenCalledWith(expect.objectContaining({ userId: owner, idempotencyKey: "payday-proposal-1" }));
    expect(workflows.confirmPaydayAllocations).toHaveBeenCalledWith(expect.objectContaining({ userId: owner, idempotencyKey: "payday-confirm-1", cycleId: ids.cycle, expectedVersion: 2 }));
    expect(workflows.editPaydayAllocations).toHaveBeenCalledWith(expect.objectContaining({ userId: owner, idempotencyKey: "payday-edit-1", cycleId: ids.cycle, expectedVersion: 2, allocations: [expect.objectContaining({ name: "Rent", amount: "30000.00", isReserved: true }), expect.objectContaining({ name: "Food", amount: "10000.00", isReserved: false })] }));
    expect(workflows.advancePaydayCycle).toHaveBeenCalledWith({ userId: owner, cycleId: ids.cycle, expectedVersion: 3, event: "allocation_posted", idempotencyKey: "payday-posted-1" });
    expect(workflows.updateBudgetLimit).toHaveBeenCalledWith({ userId: owner, budgetId: ids.budget, limitAmount: "2500.00", expectedVersion: 7, idempotencyKey: "budget-limit-7" });
    expect(workflows.submitDailyCheckin).toHaveBeenCalledWith(expect.objectContaining({ userId: owner, idempotencyKey: "checkin-idempotent", followedPlan: false, reason: "UNEXPECTED_EXPENSE" }));
  });

  it("treats an existing outbox idempotency key as a no-op before changing a budget limit", async () => {
    const tx = {
      outboxEvent: { findUnique: vi.fn().mockResolvedValue({ id: "existing" }), create: vi.fn() },
      budget: { updateMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    const service = createWorkflowMutationService({ $transaction: async (callback: (value: typeof tx) => unknown) => callback(tx) } as never);

    await expect(service.updateBudgetLimit({ userId: owner, budgetId: ids.budget, limitAmount: "2500.00", expectedVersion: 0, idempotencyKey: "budget-limit-duplicate" })).resolves.toBe("IDEMPOTENT");
    expect(tx.budget.updateMany).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("uses an owner/id/version compare-and-set and increments the version with its audit and outbox", async () => {
    const tx = {
      outboxEvent: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
      budget: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), findFirst: vi.fn() },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = createWorkflowMutationService({ $transaction: async (callback: (value: typeof tx) => unknown) => callback(tx) } as never);

    await expect(service.updateBudgetLimit({ userId: owner, budgetId: ids.budget, limitAmount: "2500.00", expectedVersion: 7, idempotencyKey: "budget-limit-cas" })).resolves.toBe("APPLIED");

    expect(tx.budget.updateMany).toHaveBeenCalledWith({ where: { id: ids.budget, userId: owner, isArchived: false, version: 7 }, data: { limitAmount: "2500.00", version: { increment: 1 } } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: owner, entityId: ids.budget, data: { limitAmount: "2500.00", expectedVersion: 7, nextVersion: 8 } }) }));
    expect(tx.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ idempotencyKey: "budget-limit-cas", payload: { limitAmount: "2500.00", expectedVersion: 7, nextVersion: 8 } }) }));
  });

  it("persists impulse intent alongside, but independently from, its category", async () => {
    const tx = {
      outboxEvent: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
      userSettings: { findUnique: vi.fn().mockResolvedValue({ version: 2, cooldownRules: [
        { minAmount: "0.00", maxAmount: "2000.00", waitMinutes: 30, maxExtensions: 1, optional: true },
        { minAmount: "2000.00", maxAmount: "5000.00", waitMinutes: 120, maxExtensions: 0, optional: false },
        { minAmount: "5000.00", maxAmount: "15000.00", waitMinutes: 1440, maxExtensions: 0, optional: false },
        { minAmount: "15000.01", maxAmount: null, waitMinutes: 4320, maxExtensions: 0, optional: false },
      ] }) },
      category: { findMany: vi.fn().mockResolvedValue([{ id: ids.category }]) },
      impulsePurchase: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = createWorkflowMutationService({ $transaction: async (callback: (value: typeof tx) => unknown) => callback(tx) } as never);

    await expect(service.createImpulse({
      userId: owner,
      id: ids.impulse,
      item: "Night market",
      amount: "3000.00",
      reason: "Compare prices first",
      intent: "WANT",
      categoryId: ids.category,
      skipOptionalCooldown: false,
      idempotencyKey: "impulse-intent-persist",
      now: "2026-08-29T09:00:00.000Z",
    })).resolves.toBe("APPLIED");

    expect(tx.impulsePurchase.create).toHaveBeenCalledWith({ data: expect.objectContaining({ intent: "WANT", categoryId: ids.category }) });
  });

  it("persists a proposed payday allocation edit through a versioned, audited, idempotent transition", async () => {
    const decimal = (value: string) => ({ toFixed: () => value });
    const tx = {
      outboxEvent: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
      paydayCycle: { findFirst: vi.fn().mockResolvedValue({ id: ids.cycle, userId: owner, state: "PROPOSED", incomeAmount: decimal("80000.00"), paydayDate: new Date("2026-08-29T00:00:00.000Z"), startDate: new Date("2026-08-29T00:00:00.000Z"), endDate: new Date("2026-09-28T00:00:00.000Z"), version: 4, allocations: [] }), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      paydayAllocation: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }), createMany: vi.fn().mockResolvedValue({ count: 2 }) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const service = createWorkflowMutationService({ $transaction: async (callback: (value: typeof tx) => unknown) => callback(tx) } as never);

    await expect(service.editPaydayAllocations({ userId: owner, cycleId: ids.cycle, expectedVersion: 4, idempotencyKey: "payday-edit-cas", allocations: [{ id: ids.impulse, name: "Rent", amount: "30000.00", isReserved: true }, { id: ids.category, name: "Food", amount: "10000.00", isReserved: false }] })).resolves.toBe("APPLIED");

    expect(tx.paydayCycle.updateMany).toHaveBeenCalledWith({ where: { id: ids.cycle, userId: owner, state: "PROPOSED", version: 4 }, data: { state: "PROPOSED", version: 5 } });
    expect(tx.paydayAllocation.createMany).toHaveBeenCalledWith({ data: expect.arrayContaining([expect.objectContaining({ paydayCycleId: ids.cycle, name: "Rent", isReserved: true }), expect.objectContaining({ paydayCycleId: ids.cycle, name: "Food", isReserved: false })]) });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "payday.allocation_edited" }) }));
    expect(tx.outboxEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: "payday.allocation_edited", idempotencyKey: "payday-edit-cas" }) }));
  });
});
