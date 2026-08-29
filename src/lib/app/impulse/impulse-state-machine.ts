import type { ImpulseEvent, ImpulseState } from "../../domain/impulse";

const transitions: Readonly<Record<ImpulseState, Readonly<Partial<Record<ImpulseEvent, ImpulseState>>>>> = {
  CREATED: { enter_wait: "PENDING", skip_wait: "DECISION" },
  PENDING: { due_reached: "DECISION" },
  EXTENDED: { due_reached: "DECISION" },
  DECISION: { buy: "BOUGHT", skip: "SKIPPED", extend_wait: "EXTENDED", decision_timeout: "EXPIRED" },
  BOUGHT: {},
  SKIPPED: {},
  EXPIRED: {},
};

export function transitionImpulseState(input: { readonly state: string; readonly version: number; readonly expectedVersion: number; readonly event: string }): { readonly state: ImpulseState; readonly version: number } {
  if (!Number.isInteger(input.version) || input.version < 0 || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 0) throw new TypeError("Impulse versions must be non-negative integers");
  if (input.version !== input.expectedVersion) throw new RangeError("Impulse callback is stale");
  const next = transitions[input.state as ImpulseState]?.[input.event as ImpulseEvent];
  if (next === undefined) throw new RangeError(`Impulse event ${input.event} is not allowed from ${input.state}`);
  return Object.freeze({ state: next, version: input.version + 1 });
}
