import { MoneyValue } from "./money";

export const IMPULSE_STATES = ["CREATED", "PENDING", "EXTENDED", "DECISION", "BOUGHT", "SKIPPED", "EXPIRED"] as const;
export type ImpulseState = (typeof IMPULSE_STATES)[number];
export const IMPULSE_INTENTS = ["NEED", "WANT", "NOT_SURE"] as const;
export type ImpulseIntent = (typeof IMPULSE_INTENTS)[number];

export function impulseIntentLabel(intent: ImpulseIntent): "Need" | "Want" | "Not sure" {
  if (intent === "NEED") return "Need";
  if (intent === "WANT") return "Want";
  return "Not sure";
}
export const IMPULSE_EVENTS = ["enter_wait", "skip_wait", "due_reached", "buy", "skip", "extend_wait", "decision_timeout"] as const;
export type ImpulseEvent = (typeof IMPULSE_EVENTS)[number];

export interface CooldownTier {
  readonly minAmount: string;
  readonly maxAmount: string | null;
  readonly waitMinutes: number;
  readonly maxExtensions: number;
  readonly optional: boolean;
}

export interface ImpulseCooldownPolicy {
  readonly ownerId: string;
  readonly version: number;
  readonly decisionWindowMinutes: number;
  readonly tiers: readonly CooldownTier[];
}

/** Product defaults are editable after seeding and shared with the seed fixture. */
export const DEFAULT_IMPULSE_COOLDOWN_RULES = Object.freeze([
  Object.freeze({ minAmount: "0.00", maxAmount: "2000.00", waitMinutes: 30, maxExtensions: 1, optional: true }),
  Object.freeze({ minAmount: "2000.00", maxAmount: "5000.00", waitMinutes: 120, maxExtensions: 0, optional: false }),
  Object.freeze({ minAmount: "5000.00", maxAmount: "15000.00", waitMinutes: 1440, maxExtensions: 0, optional: false }),
  Object.freeze({ minAmount: "15000.01", maxAmount: null, waitMinutes: 4320, maxExtensions: 0, optional: false }),
] satisfies readonly CooldownTier[]);

export function parseImpulseCooldownPolicy(input: unknown): ImpulseCooldownPolicy {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new TypeError("Cooldown policy is required");
  const raw = input as Record<string, unknown>;
  const sourceTiers = raw.tiers ?? raw.cooldownRules;
  if (typeof raw.ownerId !== "string" || raw.ownerId.trim() === "") throw new TypeError("Cooldown policy owner is required");
  if (!Number.isInteger(raw.version) || (raw.version as number) < 0) throw new TypeError("Cooldown policy version must be non-negative");
  const decisionWindowMinutes = raw.decisionWindowMinutes ?? 1440;
  if (!Number.isInteger(decisionWindowMinutes) || (decisionWindowMinutes as number) <= 0 || (decisionWindowMinutes as number) > 10080) throw new RangeError("Cooldown decision window must be a non-negative bounded duration greater than zero");
  if (!Array.isArray(sourceTiers) || sourceTiers.length === 0 || sourceTiers.length > 12) throw new RangeError("Cooldown tiers must be bounded and exhaustive");

  const tiers = sourceTiers.map((entry, index) => parseTier(normalizeLegacyTier(entry, index), index));
  let previous: CooldownTier | undefined;
  for (const [index, tier] of tiers.entries()) {
    if (previous !== undefined) {
      if (previous.maxAmount === null) throw new RangeError("Cooldown tiers must be ordered");
      const priorMaximum = MoneyValue.parse(previous.maxAmount);
      const nextMinimum = MoneyValue.parse(tier.minAmount);
      const adjacentExclusive = priorMaximum.raw === nextMinimum.raw;
      const adjacentInclusive = priorMaximum.add(MoneyValue.parse("0.01")).raw === nextMinimum.raw;
      if (!adjacentExclusive && !adjacentInclusive) throw new RangeError("Cooldown tiers must not have a gap");
    } else if (MoneyValue.parse(tier.minAmount).raw !== "0.00") {
      throw new RangeError("Cooldown tiers must be ordered from zero");
    }
    previous = tiers[index];
  }
  if (previous?.maxAmount !== null) throw new RangeError("Cooldown tiers must be exhaustive");

  return Object.freeze({ ownerId: raw.ownerId, version: raw.version as number, decisionWindowMinutes: decisionWindowMinutes as number, tiers: Object.freeze(tiers) });
}

export function resolveCooldownForAmount(policy: ImpulseCooldownPolicy, amount: unknown): { readonly state: "PENDING"; readonly waitMinutes: number; readonly maxExtensions: number; readonly optional: boolean } {
  const money = parsePositiveExactMoney(amount);
  const tier = policy.tiers.find((candidate, index) => {
    const min = MoneyValue.parse(candidate.minAmount);
    const max = candidate.maxAmount === null ? undefined : MoneyValue.parse(candidate.maxAmount);
    const next = policy.tiers[index + 1];
    const includesMaximum = max !== undefined && next !== undefined && max.add(MoneyValue.parse("0.01")).raw === MoneyValue.parse(next.minAmount).raw;
    const belowMaximum = max === undefined || money.subtract(max).raw.startsWith("-") || (includesMaximum && money.raw === max.raw);
    return !money.subtract(min).raw.startsWith("-") && belowMaximum;
  });
  if (tier === undefined) throw new RangeError("Cooldown policy does not cover this amount");
  return Object.freeze({ state: "PENDING", waitMinutes: tier.waitMinutes, maxExtensions: tier.maxExtensions, optional: tier.optional });
}

export function parsePositiveExactMoney(amount: unknown): MoneyValue {
  if (typeof amount !== "string") throw new TypeError("Amount must be a money decimal string");
  if (amount.startsWith("-")) throw new TypeError("Amount must be a positive decimal");
  if (!/^(?:0|[1-9]\d*)\.\d{2}$/.test(amount)) throw new TypeError("Amount must be a money decimal string");
  const money = MoneyValue.parse(amount);
  if (money.raw === "0.00") throw new RangeError("Amount must be positive");
  return money;
}

function parseTier(input: unknown, index: number): CooldownTier {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new TypeError(`Cooldown tier ${index} is invalid`);
  const raw = input as Record<string, unknown>;
  if (typeof raw.minAmount !== "string" || !/^(?:0|[1-9]\d*)\.\d{2}$/.test(raw.minAmount)) throw new TypeError("Cooldown tier minimum must be an exact money decimal");
  if (raw.maxAmount !== null && (typeof raw.maxAmount !== "string" || !/^(?:0|[1-9]\d*)\.\d{2}$/.test(raw.maxAmount))) throw new TypeError("Cooldown tier maximum must be an exact money decimal or null");
  if (!Number.isInteger(raw.waitMinutes) || (raw.waitMinutes as number) <= 0 || (raw.waitMinutes as number) > 10080) throw new RangeError("Cooldown duration must be positive and bounded");
  if (!Number.isInteger(raw.maxExtensions) || (raw.maxExtensions as number) < 0 || (raw.maxExtensions as number) > 10) throw new RangeError("Cooldown extension count must be non-negative and bounded");
  if (typeof raw.optional !== "boolean") throw new TypeError("Cooldown optional flag is required");
  if (raw.maxAmount !== null) {
    const width = MoneyValue.parse(raw.maxAmount).subtract(MoneyValue.parse(raw.minAmount)).raw;
    if (width === "0.00" || width.startsWith("-")) throw new RangeError("Cooldown tiers must be ordered");
  }
  return Object.freeze({ minAmount: raw.minAmount, maxAmount: raw.maxAmount as string | null, waitMinutes: raw.waitMinutes as number, maxExtensions: raw.maxExtensions as number, optional: raw.optional });
}

/** Supports pre-Task-12 UserSettings JSON without changing any configured thresholds. */
function normalizeLegacyTier(input: unknown, index: number): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return input;
  const raw = input as Record<string, unknown>;
  if (!("durationMinutes" in raw) && !("minimum" in raw) && !("maximum" in raw)) return input;
  return {
    minAmount: raw.minimum ?? (index === 0 ? "0.00" : undefined),
    maxAmount: raw.maximum ?? null,
    waitMinutes: raw.durationMinutes,
    maxExtensions: index === 0 ? 1 : 0,
    optional: index === 0,
  };
}
