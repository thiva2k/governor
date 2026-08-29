import { MoneyValue } from "./money";

export type SavingsGoalState = "ACTIVE" | "PAUSED" | "COMPLETED";
export type SavingsMilestoneState = "LOCKED" | "ELIGIBLE" | "REACHED_PENDING_REVIEW" | "UNLOCKED";
export interface SavingsMilestone { readonly id: string; readonly amount: string; readonly state: SavingsMilestoneState; readonly version: number; readonly reviewedAt?: string; }

const money = /^(?:0|[1-9]\d*)\.\d{2}$/;
function amount(value: string, label: string): MoneyValue {
  if (!money.test(value)) throw new TypeError(`${label} must be a non-negative DECIMAL(14,2) string`);
  return MoneyValue.parse(value);
}

export function evaluateSavingsMilestones(input: { readonly currentAmount: string; readonly milestones: readonly SavingsMilestone[] }): readonly { readonly id: string; readonly state: SavingsMilestoneState; readonly version: number }[] {
  const balance = amount(input.currentAmount, "Savings amount");
  let previous: MoneyValue | undefined;
  const targets = new Set<string>();
  for (const milestone of input.milestones) {
    const target = amount(milestone.amount, "Milestone amount");
    if (target.raw === "0.00" || targets.has(target.raw)) throw new RangeError("duplicate milestone target amounts are not allowed");
    if (previous !== undefined && !previous.subtract(target).raw.startsWith("-")) throw new RangeError("Milestones must be ordered by increasing target amount");
    targets.add(target.raw);
    previous = target;
  }
  const current = input.milestones.find((item) => item.state !== "UNLOCKED");
  if (current === undefined || current.state === "REACHED_PENDING_REVIEW") return Object.freeze([]);
  if (current.state === "LOCKED") return Object.freeze([{ id: current.id, state: "ELIGIBLE", version: current.version + 1 }]);
  if (!balance.subtract(amount(current.amount, "Milestone amount")).raw.startsWith("-")) return Object.freeze([{ id: current.id, state: "REACHED_PENDING_REVIEW", version: current.version + 1 }]);
  return Object.freeze([]);
}
