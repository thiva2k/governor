import { z } from "zod";

import { validatePaydayAllocations, type PaydayAllocation, type PaydayState } from "../../domain/payday";
import { transitionPaydayCycle } from "./payday-state-machine";

const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const version = z.number().int().nonnegative();
const id = z.string().uuid();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const paydayState = z.enum(["OPEN", "PROPOSED", "CONFIRMED", "ALLOCATED", "ACTIVE", "CLOSED"]);
const event = z.enum(["salary_received", "allocation_edit", "allocate_confirm", "allocation_posted", "allocation_effective", "period_end", "cancellation"]);
const allocation = z.object({ id, name: z.string().trim().min(1), amount: money, isReserved: z.boolean() }).strict();
const cycle = z.object({ id, userId: id, state: paydayState, incomeAmount: money, paydayDate: z.iso.date(), startDate: z.iso.date(), endDate: z.iso.date(), version }).strict();
const inputSchema = z.object({ userId: id, idempotencyKey: key, cycle, event, expectedVersion: version, allocations: z.array(allocation) }).strict();

export function createPaydayWriteCommand(input: unknown): {
  readonly cycle: { readonly aggregate: "payday_cycle"; readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly expectedState: PaydayState; readonly nextState: PaydayState; readonly nextVersion: number };
  readonly allocations: readonly { readonly operation: "CREATE"; readonly id: string; readonly paydayCycleId: string; readonly name: string; readonly amount: string; readonly isReserved: boolean; readonly isRepresented: false }[];
  readonly audit: { readonly userId: string; readonly entityType: "PaydayCycle"; readonly entityId: string; readonly action: string; readonly data: { readonly expectedVersion: number; readonly nextVersion: number; readonly allocationIds: readonly string[] } };
  readonly outbox: { readonly userId: string; readonly type: string; readonly aggregateType: "PaydayCycle"; readonly aggregateId: string; readonly expectedState: PaydayState; readonly idempotencyKey: string; readonly payload: { readonly allocationIds: readonly string[] }; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
} {
  const command = inputSchema.parse(input);
  if (command.userId !== command.cycle.userId) throw new RangeError("Cross-owner payday data is not allowed");
  if (command.cycle.version !== command.expectedVersion) throw new RangeError("Payday cycle version is stale");
  const transition = transitionPaydayCycle({ state: command.cycle.state, version: command.cycle.version, event: command.event, expectedVersion: command.expectedVersion });
  const writesAllocations = command.event === "allocation_edit" || command.event === "allocate_confirm";
  if (writesAllocations) validatePaydayAllocations({ incomeAmount: command.cycle.incomeAmount, allocations: command.allocations as readonly PaydayAllocation[] });
  if (!writesAllocations && command.allocations.length !== 0) throw new RangeError("Payday lifecycle transitions do not accept allocation writes");
  const allocationIds = Object.freeze(command.allocations.map((item) => item.id));
  const action = command.event === "allocation_edit"
    ? "payday.allocation_edited"
    : command.event === "allocate_confirm"
      ? "payday.allocation_confirmed"
      : `payday.${command.event}`;
  return Object.freeze({
    cycle: { aggregate: "payday_cycle" as const, id: command.cycle.id, userId: command.userId, expectedVersion: command.expectedVersion, expectedState: command.cycle.state, nextState: transition.state, nextVersion: transition.version },
    allocations: writesAllocations ? command.allocations.map((item) => Object.freeze({ operation: "CREATE" as const, id: item.id, paydayCycleId: command.cycle.id, name: item.name, amount: item.amount, isReserved: item.isReserved, isRepresented: false as const })) : [],
    audit: { userId: command.userId, entityType: "PaydayCycle" as const, entityId: command.cycle.id, action, data: { expectedVersion: command.expectedVersion, nextVersion: transition.version, allocationIds } },
    outbox: { userId: command.userId, type: action, aggregateType: "PaydayCycle" as const, aggregateId: command.cycle.id, expectedState: command.cycle.state, idempotencyKey: command.idempotencyKey, payload: { allocationIds }, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}
