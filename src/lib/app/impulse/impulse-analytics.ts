import Decimal from "decimal.js";

import { MoneyValue } from "../../domain/money";
import { IMPULSE_STATES, type ImpulseState } from "../../domain/impulse";

interface ImpulseSnapshot {
  readonly id: string;
  readonly userId: string;
  readonly state: ImpulseState;
  readonly amount: string;
  readonly createdAt: string;
  readonly decidedAt?: string;
}

export function summarizeImpulseAnalytics(input: { readonly owner: string; readonly impulses: readonly unknown[] }): { readonly owner: string; readonly totalEntries: number; readonly boughtCount: number; readonly skippedCount: number; readonly expiredCount: number; readonly avoidedCount: number; readonly totalMoneyAvoided: string; readonly averageCoolingOffMinutes: string; readonly largestAvoidedPurchase: string } {
  if (typeof input.owner !== "string" || input.owner.length === 0) throw new TypeError("Analytics owner is required");
  const snapshots = new Map<string, ImpulseSnapshot>();
  for (const rawImpulse of input.impulses) {
    const impulse = validateSnapshot(input.owner, rawImpulse);
    const existing = snapshots.get(impulse.id);
    if (existing !== undefined && JSON.stringify(existing) !== JSON.stringify(impulse)) throw new RangeError("conflicting duplicate impulse snapshot");
    snapshots.set(impulse.id, impulse);
  }
  const entries = [...snapshots.values()];
  const avoided = entries.filter((item) => item.state === "SKIPPED" || item.state === "EXPIRED");
  const totalMoneyAvoided = avoided.reduce((total, item) => total.add(MoneyValue.parse(item.amount)), MoneyValue.parse("0.00"));
  const largestAvoidedPurchase = avoided.reduce((largest, item) => MoneyValue.parse(item.amount).subtract(largest).raw.startsWith("-") ? largest : MoneyValue.parse(item.amount), MoneyValue.parse("0.00"));
  const terminal = entries.filter((item) => item.state === "BOUGHT" || item.state === "SKIPPED" || item.state === "EXPIRED");
  const averageCoolingOffMinutes = averageElapsedMinutes(terminal);
  return Object.freeze({
    owner: input.owner,
    totalEntries: entries.length,
    boughtCount: entries.filter((item) => item.state === "BOUGHT").length,
    skippedCount: entries.filter((item) => item.state === "SKIPPED").length,
    expiredCount: entries.filter((item) => item.state === "EXPIRED").length,
    avoidedCount: avoided.length,
    totalMoneyAvoided: totalMoneyAvoided.raw,
    averageCoolingOffMinutes,
    largestAvoidedPurchase: largestAvoidedPurchase.raw,
  });
}

function validateSnapshot(owner: string, input: unknown): ImpulseSnapshot {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new TypeError("Impulse snapshot is malformed");
  const item = input as ImpulseSnapshot;
  if (item.userId !== owner) throw new RangeError("Impulse analytics owner mismatch");
  if (typeof item.id !== "string" || item.id.length === 0 || !IMPULSE_STATES.includes(item.state)) throw new TypeError("Impulse snapshot is malformed");
  try { MoneyValue.parse(item.amount); } catch { throw new TypeError("Impulse analytics amount is invalid"); }
  if (Number.isNaN(Date.parse(item.createdAt))) throw new TypeError("Impulse created timestamp is invalid");
  if (item.state === "BOUGHT" || item.state === "SKIPPED" || item.state === "EXPIRED") {
    if (item.decidedAt === undefined || Number.isNaN(Date.parse(item.decidedAt))) throw new TypeError("Terminal impulse decided timestamp is required");
    if (Date.parse(item.decidedAt) < Date.parse(item.createdAt)) throw new RangeError("Cooling-off elapsed time cannot be negative");
  }
  return item;
}

/** Exact arithmetic mean of terminal cooling-off elapsed time, serialized as decimal minutes. */
function averageElapsedMinutes(terminal: readonly ImpulseSnapshot[]): string {
  if (terminal.length === 0) return "0.00";
  const elapsedMilliseconds = terminal.reduce((total, item) => total + BigInt(Date.parse(item.decidedAt!) - Date.parse(item.createdAt)), 0n);
  return new Decimal(elapsedMilliseconds.toString())
    .dividedBy(60_000)
    .dividedBy(terminal.length)
    .toFixed(2, Decimal.ROUND_HALF_UP);
}
