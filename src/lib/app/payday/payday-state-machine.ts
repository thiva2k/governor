import type { PaydayEvent, PaydayState } from "../../domain/payday";

const transitions: Readonly<Record<PaydayState, Readonly<Partial<Record<PaydayEvent, PaydayState>>>>> = {
  OPEN: { salary_received: "PROPOSED", cancellation: "CLOSED" },
  PROPOSED: { allocation_edit: "PROPOSED", allocate_confirm: "CONFIRMED", cancellation: "CLOSED" },
  CONFIRMED: { allocation_posted: "ALLOCATED", cancellation: "CLOSED" },
  ALLOCATED: { allocation_effective: "ACTIVE", cancellation: "CLOSED" },
  ACTIVE: { period_end: "CLOSED", cancellation: "CLOSED" },
  CLOSED: {},
};

export function transitionPaydayCycle(input: { readonly state: string; readonly version: number; readonly event: string; readonly expectedVersion: number }): { readonly state: PaydayState; readonly version: number } {
  if (!Number.isInteger(input.version) || input.version < 0 || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) throw new TypeError("Versions must be non-negative integers");
  if (input.version !== input.expectedVersion) throw new RangeError("Payday cycle version is stale");
  const next = transitions[input.state as PaydayState]?.[input.event as PaydayEvent];
  if (next === undefined) throw new RangeError(`Payday event ${input.event} is not allowed from ${input.state}`);
  return Object.freeze({ state: next, version: input.version + 1 });
}
