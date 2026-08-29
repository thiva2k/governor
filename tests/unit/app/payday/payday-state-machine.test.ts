import { describe, expect, it } from "vitest";

import { calculateReservedEncumbrance, validatePaydayAllocations } from "../../../../src/lib/domain/payday";
import { transitionPaydayCycle } from "../../../../src/lib/app/payday/payday-state-machine";
import { createPaydayWriteCommand } from "../../../../src/lib/app/payday/payday-service";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  cycle: "33333333-3333-4333-8333-333333333333",
  allocation: "44444444-4444-4444-8444-444444444444",
  allocationTwo: "55555555-5555-4555-8555-555555555555",
} as const;

const proposedCycle = {
  id: ids.cycle,
  userId: ids.owner,
  state: "PROPOSED" as const,
  incomeAmount: "100.00",
  paydayDate: "2026-08-29",
  startDate: "2026-08-29",
  endDate: "2026-09-28",
  version: 4,
};

const allocations = [
  { id: ids.allocation, name: "Rent", amount: "60.01", isReserved: true, isRepresented: false },
  { id: ids.allocationTwo, name: "Food", amount: "39.99", isReserved: false, isRepresented: false },
] as const;
const confirmationAllocations = allocations.map(({ id, name, amount, isReserved }) => ({ id, name, amount, isReserved }));

describe("payday state machine", () => {
  it("implements the complete versioned workflow matrix and terminal closure", () => {
    const cases = [
      ["OPEN", "salary_received", "PROPOSED"],
      ["PROPOSED", "allocation_edit", "PROPOSED"],
      ["PROPOSED", "allocate_confirm", "CONFIRMED"],
      ["CONFIRMED", "allocation_posted", "ALLOCATED"],
      ["ALLOCATED", "allocation_effective", "ACTIVE"],
      ["ACTIVE", "period_end", "CLOSED"],
    ] as const;

    for (const [state, event, nextState] of cases) {
      expect(transitionPaydayCycle({ state, version: 8, event, expectedVersion: 8 })).toEqual({
        state: nextState,
        version: 9,
      });
    }

    for (const state of ["OPEN", "PROPOSED", "CONFIRMED", "ALLOCATED", "ACTIVE"] as const) {
      expect(transitionPaydayCycle({ state, version: 1, event: "cancellation", expectedVersion: 1 })).toEqual({ state: "CLOSED", version: 2 });
    }
    for (const event of ["salary_received", "allocation_edit", "allocate_confirm", "allocation_posted", "allocation_effective", "period_end", "cancellation"] as const) {
      expect(() => transitionPaydayCycle({ state: "CLOSED", version: 1, event, expectedVersion: 1 })).toThrow("not allowed");
    }
  });

  it("rejects stale, invalid, or replayed transitions except the versioned allocation edit", () => {
    expect(() => transitionPaydayCycle({ state: "PROPOSED", version: 3, event: "allocate_confirm", expectedVersion: 2 })).toThrow("stale");
    expect(() => transitionPaydayCycle({ state: "OPEN", version: 3, event: "allocate_confirm", expectedVersion: 3 })).toThrow("not allowed");
    expect(() => transitionPaydayCycle({ state: "ACTIVE", version: 3, event: "allocation_effective", expectedVersion: 3 })).toThrow("not allowed");
    expect(transitionPaydayCycle({ state: "PROPOSED", version: 3, event: "allocation_edit", expectedVersion: 3 })).toEqual({ state: "PROPOSED", version: 4 });
  });

  it("keeps allocation money exact, validates names and IDs, and rejects total overflow", () => {
    expect(validatePaydayAllocations({ incomeAmount: "100.00", allocations })).toEqual({ total: "100.00", unallocated: "0.00" });
    expect(validatePaydayAllocations({ incomeAmount: "100.00", allocations: [{ ...allocations[0], amount: "60.00" }] })).toEqual({ total: "60.00", unallocated: "40.00" });
    expect(() => validatePaydayAllocations({ incomeAmount: "100.00", allocations: [{ ...allocations[0], amount: "100.01" }] })).toThrow("over-allocation");
    expect(() => validatePaydayAllocations({ incomeAmount: "100.00", allocations: [{ ...allocations[0], name: "" }] })).toThrow();
    expect(() => validatePaydayAllocations({ incomeAmount: "100.00", allocations: [{ ...allocations[0], id: ids.allocationTwo }, { ...allocations[1], id: ids.allocationTwo }] })).toThrow();
    expect(() => validatePaydayAllocations({ incomeAmount: "100.00", allocations: [{ ...allocations[0], name: allocations[1].name }, allocations[1]] })).toThrow();
    expect(() => validatePaydayAllocations({ incomeAmount: "100.00", allocations: [{ ...allocations[0], amount: "0.00" }] })).toThrow();
    expect(() => validatePaydayAllocations({ incomeAmount: "999999999999.99", allocations: [{ ...allocations[0], amount: "999999999999.99" }, { ...allocations[1], amount: "0.01" }] })).toThrow();
  });

  it("makes only confirmed reserved allocations encumbrances until their cleared representation", () => {
    expect(calculateReservedEncumbrance({ state: "PROPOSED", allocations })).toBe("0.00");
    expect(calculateReservedEncumbrance({ state: "CONFIRMED", allocations })).toBe("60.01");
    expect(calculateReservedEncumbrance({ state: "ACTIVE", allocations: [{ ...allocations[0], isRepresented: true }, allocations[1]] })).toBe("0.00");
  });

  it("builds a declarative owner-scoped atomic confirmation plan and deterministic retry", () => {
    const input = { userId: ids.owner, idempotencyKey: "payday-confirm-2026-08-29", cycle: proposedCycle, event: "allocate_confirm" as const, expectedVersion: 4, allocations: confirmationAllocations };
    const command = createPaydayWriteCommand(input);
    const retry = createPaydayWriteCommand(input);

    expect(command).toMatchObject({
      cycle: { id: ids.cycle, userId: ids.owner, expectedVersion: 4, nextState: "CONFIRMED", nextVersion: 5 },
      allocations: [
        { operation: "CREATE", id: ids.allocation, paydayCycleId: ids.cycle, isReserved: true, isRepresented: false },
        { operation: "CREATE", id: ids.allocationTwo, paydayCycleId: ids.cycle, isReserved: false, isRepresented: false },
      ],
      audit: { userId: ids.owner, entityType: "PaydayCycle", entityId: ids.cycle, action: "payday.allocation_confirmed", data: { expectedVersion: 4, nextVersion: 5 } },
      outbox: { userId: ids.owner, type: "payday.allocation_confirmed", aggregateType: "PaydayCycle", aggregateId: ids.cycle, expectedState: "PROPOSED", idempotencyKey: "payday-confirm-2026-08-29", payload: { allocationIds: [ids.allocation, ids.allocationTwo] }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey", key: "payday-confirm-2026-08-29" } },
    });
    expect(command.cycle).toMatchObject({ aggregate: "payday_cycle", expectedState: "PROPOSED" });
    expect(command.allocations.every((item) => item.operation === "CREATE" && !Object.hasOwn(item, "expectedVersion") && !Object.hasOwn(item, "nextVersion"))).toBe(true);
    expect(command).toEqual(retry);
    expect(JSON.stringify(command)).not.toMatch(/payment|transfer/i);
  });

  it("builds versioned allocation edits and non-payment lifecycle transitions", () => {
    const edit = createPaydayWriteCommand({ userId: ids.owner, idempotencyKey: "payday-edit-2026-08-29", cycle: proposedCycle, event: "allocation_edit" as const, expectedVersion: 4, allocations: confirmationAllocations });
    expect(edit).toMatchObject({
      cycle: { expectedState: "PROPOSED", nextState: "PROPOSED", expectedVersion: 4, nextVersion: 5 },
      audit: { action: "payday.allocation_edited" },
      outbox: { type: "payday.allocation_edited", expectedState: "PROPOSED" },
    });

    const posted = createPaydayWriteCommand({ userId: ids.owner, idempotencyKey: "payday-posted-2026-08-29", cycle: { ...proposedCycle, state: "CONFIRMED" as const, version: 5 }, event: "allocation_posted" as const, expectedVersion: 5, allocations: [] });
    expect(posted).toMatchObject({ cycle: { expectedState: "CONFIRMED", nextState: "ALLOCATED", nextVersion: 6 }, audit: { action: "payday.allocation_posted" }, outbox: { type: "payday.allocation_posted", expectedState: "CONFIRMED" } });
    expect(JSON.stringify({ edit, posted })).not.toMatch(/bank|payment|transfer/i);
  });

  it("rejects malformed commands, dates, owner mismatches, and stale confirmation snapshots", () => {
    const input = { userId: ids.owner, idempotencyKey: "payday-confirm-2", cycle: proposedCycle, event: "allocate_confirm" as const, expectedVersion: 4, allocations: confirmationAllocations };
    expect(() => createPaydayWriteCommand({ ...input, userId: ids.otherOwner, cycle: { ...proposedCycle, userId: ids.owner } })).toThrow("owner");
    expect(() => createPaydayWriteCommand({ ...input, cycle: { ...proposedCycle, version: 3 } })).toThrow("stale");
    expect(() => createPaydayWriteCommand({ ...input, idempotencyKey: "" })).toThrow();
    expect(() => createPaydayWriteCommand({ ...input, cycle: { ...proposedCycle, id: "not-a-uuid", paydayDate: "2026-02-29" } })).toThrow();
    expect(() => createPaydayWriteCommand({ ...input, event: "not-an-event" })).toThrow();
    expect(() => createPaydayWriteCommand({ ...input, allocations: [{ ...confirmationAllocations[0], version: 1 }] })).toThrow();
    expect(() => createPaydayWriteCommand({ ...input, allocations: [{ ...confirmationAllocations[0], paydayCycleId: ids.otherOwner }] })).toThrow();
    expect(() => createPaydayWriteCommand({ ...input, allocations: [{ ...confirmationAllocations[0], isRepresented: true }] })).toThrow();
  });
});
