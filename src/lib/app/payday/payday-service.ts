import { z } from "zod";

import { validatePaydayAllocations, type PaydayAllocation, type PaydayEvent, type PaydayState } from "../../domain/payday";
import { transitionPaydayCycle } from "./payday-state-machine";

const key = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9:_-]+$/);
const version = z.number().int().nonnegative();
const id = z.string().uuid();
const money = z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/);
const allocation = z.object({ id, name: z.string().trim().min(1), amount: money, isReserved: z.boolean(), isRepresented: z.boolean(), version }).strict();
const cycle = z.object({ id, userId: id, state: z.string(), incomeAmount: money, paydayDate: z.iso.date(), startDate: z.iso.date(), endDate: z.iso.date(), version }).strict();
const inputSchema = z.object({ userId: id, idempotencyKey: key, cycle, event: z.string(), expectedVersion: version, allocations: z.array(allocation) }).strict();

export function createPaydayWriteCommand(input: unknown): {
  readonly cycle: { readonly id: string; readonly userId: string; readonly expectedVersion: number; readonly nextState: PaydayState; readonly nextVersion: number };
  readonly allocations: readonly { readonly operation: "UPSERT"; readonly id: string; readonly paydayCycleId: string; readonly name: string; readonly amount: string; readonly isReserved: boolean; readonly isRepresented: false; readonly expectedVersion: number; readonly nextVersion: number }[];
  readonly audit: { readonly action: "payday.allocation_confirmed"; readonly userId: string; readonly entityId: string; readonly payload: { readonly expectedVersion: number; readonly nextVersion: number } };
  readonly outbox: { readonly type: "payday.allocation_confirmed"; readonly aggregateId: string; readonly idempotencyKey: string; readonly idempotency: { readonly uniqueConstraint: "OutboxEvent.idempotencyKey"; readonly key: string } };
} {
  const command = inputSchema.parse(input);
  if (command.userId !== command.cycle.userId) throw new RangeError("Cross-owner payday data is not allowed");
  if (command.cycle.version !== command.expectedVersion) throw new RangeError("Payday cycle version is stale");
  const transition = transitionPaydayCycle({ state: command.cycle.state, version: command.cycle.version, event: command.event as PaydayEvent, expectedVersion: command.expectedVersion });
  if (command.event !== "allocate_confirm") throw new RangeError("Only allocate_confirm creates a payday allocation write plan");
  validatePaydayAllocations({ incomeAmount: command.cycle.incomeAmount, allocations: command.allocations as readonly PaydayAllocation[] });
  return Object.freeze({
    cycle: { id: command.cycle.id, userId: command.userId, expectedVersion: command.expectedVersion, nextState: transition.state, nextVersion: transition.version },
    allocations: command.allocations.map((item) => Object.freeze({ operation: "UPSERT" as const, id: item.id, paydayCycleId: command.cycle.id, name: item.name, amount: item.amount, isReserved: item.isReserved, isRepresented: false as const, expectedVersion: item.version, nextVersion: item.version + 1 })),
    audit: { action: "payday.allocation_confirmed" as const, userId: command.userId, entityId: command.cycle.id, payload: { expectedVersion: command.expectedVersion, nextVersion: transition.version } },
    outbox: { type: "payday.allocation_confirmed" as const, aggregateId: command.cycle.id, idempotencyKey: command.idempotencyKey, idempotency: { uniqueConstraint: "OutboxEvent.idempotencyKey" as const, key: command.idempotencyKey } },
  });
}
