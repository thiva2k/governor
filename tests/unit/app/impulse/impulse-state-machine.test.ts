import { describe, expect, it } from "vitest";

import {
  parseImpulseCooldownPolicy,
  resolveCooldownForAmount,
} from "../../../../src/lib/domain/impulse";
import { transitionImpulseState } from "../../../../src/lib/app/impulse/impulse-state-machine";

const defaultPolicy = {
  decisionWindowMinutes: 1440,
  tiers: [
    { minAmount: "0.00", maxAmount: "2000.00", waitMinutes: 30, maxExtensions: 1, optional: true },
    { minAmount: "2000.00", maxAmount: "5000.00", waitMinutes: 120, maxExtensions: 0, optional: false },
    { minAmount: "5000.00", maxAmount: "15000.01", waitMinutes: 1440, maxExtensions: 0, optional: false },
    { minAmount: "15000.01", maxAmount: null, waitMinutes: 4320, maxExtensions: 0, optional: false },
  ],
} as const;

describe("impulse cooldown policy", () => {
  it("validates ordered, non-overlapping, exhaustive tiers and bounded extension limits", () => {
    const parsed = parseImpulseCooldownPolicy({ ownerId: "11111111-1111-4111-8111-111111111111", ...defaultPolicy, version: 1 });
    expect(parsed).toMatchObject({ decisionWindowMinutes: 1440, tiers: [{ optional: true, maxExtensions: 1 }, { maxExtensions: 0 }, { maxExtensions: 0 }, { maxExtensions: 0 }] });
    expect(() => parseImpulseCooldownPolicy({ ownerId: "11111111-1111-4111-8111-111111111111", ...defaultPolicy, decisionWindowMinutes: 0, version: 1 })).toThrow("non-negative");
    expect(() => parseImpulseCooldownPolicy({ ownerId: "11111111-1111-4111-8111-111111111111", ...defaultPolicy, tiers: [defaultPolicy.tiers[1], defaultPolicy.tiers[0], defaultPolicy.tiers[2], defaultPolicy.tiers[3]], version: 1 })).toThrow("ordered");
    expect(() => parseImpulseCooldownPolicy({ ownerId: "11111111-1111-4111-8111-111111111111", ...defaultPolicy, tiers: [
      { ...defaultPolicy.tiers[0], maxAmount: "3000.00" },
      { ...defaultPolicy.tiers[1], minAmount: "2500.00", maxAmount: "5000.00", waitMinutes: 120, maxExtensions: 0, optional: false },
      defaultPolicy.tiers[2],
      defaultPolicy.tiers[3],
    ], version: 1 })).toThrow("gap");
  });

  it("maps configured amount tiers to mandatory and optional waits", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: "11111111-1111-4111-8111-111111111111", ...defaultPolicy, version: 1 });
    expect(resolveCooldownForAmount(policy, "1.00")).toEqual({
      state: "PENDING",
      waitMinutes: 30,
      maxExtensions: 1,
      optional: true,
    });
    expect(resolveCooldownForAmount(policy, "1999.99")).toMatchObject({ state: "PENDING", waitMinutes: 30 });
    expect(resolveCooldownForAmount(policy, "2000.00")).toEqual({ state: "PENDING", waitMinutes: 120, maxExtensions: 0, optional: false });
    expect(resolveCooldownForAmount(policy, "15000.00")).toEqual({ state: "PENDING", waitMinutes: 1440, maxExtensions: 0, optional: false });
    expect(resolveCooldownForAmount(policy, "25000.00")).toEqual({ state: "PENDING", waitMinutes: 4320, maxExtensions: 0, optional: false });
  });

  it("requires money amounts to be positive decimal strings", () => {
    const policy = parseImpulseCooldownPolicy({ ownerId: "11111111-1111-4111-8111-111111111111", ...defaultPolicy, version: 1 });
    expect(() => resolveCooldownForAmount(policy, "0.00")).toThrow("positive");
    expect(() => resolveCooldownForAmount(policy, "-1.00")).toThrow("decimal");
    expect(() => resolveCooldownForAmount(policy, "abc")).toThrow("money");
  });
});

describe("impulse state machine", () => {
  it("enforces complete deterministic nonterminal transitions and CAS-safe versions", () => {
    expect(transitionImpulseState({ state: "CREATED", version: 1, expectedVersion: 1, event: "skip_wait" })).toEqual({ state: "DECISION", version: 2 });
    expect(transitionImpulseState({ state: "CREATED", version: 4, expectedVersion: 4, event: "enter_wait" })).toEqual({ state: "PENDING", version: 5 });
    expect(transitionImpulseState({ state: "PENDING", version: 2, expectedVersion: 2, event: "due_reached" })).toEqual({ state: "DECISION", version: 3 });
    expect(transitionImpulseState({ state: "EXTENDED", version: 5, expectedVersion: 5, event: "due_reached" })).toEqual({ state: "DECISION", version: 6 });
    expect(transitionImpulseState({ state: "DECISION", version: 3, expectedVersion: 3, event: "buy" })).toEqual({ state: "BOUGHT", version: 4 });
    expect(transitionImpulseState({ state: "DECISION", version: 3, expectedVersion: 3, event: "skip" })).toEqual({ state: "SKIPPED", version: 4 });
    expect(transitionImpulseState({ state: "DECISION", version: 3, expectedVersion: 3, event: "extend_wait" })).toEqual({ state: "EXTENDED", version: 4 });
    expect(transitionImpulseState({ state: "DECISION", version: 3, expectedVersion: 3, event: "decision_timeout" })).toEqual({ state: "EXPIRED", version: 4 });
  });

  it("rejects stale callbacks, owner-state mismatches, and terminal transitions", () => {
    expect(() => transitionImpulseState({ state: "PENDING", version: 2, expectedVersion: 3, event: "due_reached" })).toThrow("stale");
    for (const terminal of ["BOUGHT", "SKIPPED", "EXPIRED"] as const) {
      for (const event of ["due_reached", "buy", "skip", "extend_wait", "decision_timeout", "enter_wait", "skip_wait"] as const) {
        expect(() => transitionImpulseState({ state: terminal, version: 1, expectedVersion: 1, event })).toThrow("not allowed");
      }
    }
  });
});
