import { MoneyValue } from "./money";

export type PaydayState = "OPEN" | "PROPOSED" | "CONFIRMED" | "ALLOCATED" | "ACTIVE" | "CLOSED";
export type PaydayEvent = "salary_received" | "allocation_edit" | "allocate_confirm" | "allocation_posted" | "allocation_effective" | "period_end" | "cancellation";

export interface PaydayAllocation {
  readonly id: string;
  readonly name: string;
  readonly amount: string;
  readonly isReserved: boolean;
  readonly isRepresented: boolean;
  readonly version: number;
}

const money = /^(?:0|[1-9]\d*)\.\d{2}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertPaydayIdentifier(value: string, label: string): void {
  if (!uuid.test(value)) throw new TypeError(`${label} must be a UUID`);
}

export function assertPaydayMoney(value: string, label: string): MoneyValue {
  if (!money.test(value)) throw new TypeError(`${label} must be a positive DECIMAL(14,2) string`);
  const parsed = MoneyValue.parse(value);
  if (parsed.raw === "0.00") throw new RangeError(`${label} must be positive`);
  return parsed;
}

export function validatePaydayAllocations(input: { readonly incomeAmount: string; readonly allocations: readonly PaydayAllocation[] }): { readonly total: string; readonly unallocated: string } {
  const income = assertPaydayMoney(input.incomeAmount, "Income amount");
  const ids = new Set<string>();
  const names = new Set<string>();
  let total = MoneyValue.parse("0.00");
  for (const allocation of input.allocations) {
    assertPaydayIdentifier(allocation.id, "Allocation id");
    const name = allocation.name.trim();
    if (!name || ids.has(allocation.id) || names.has(name)) throw new RangeError("Allocation names and IDs must be unique and nonempty");
    ids.add(allocation.id);
    names.add(name);
    total = total.add(assertPaydayMoney(allocation.amount, "Allocation amount"));
  }
  if (total.subtract(income).raw.startsWith("-")) return Object.freeze({ total: total.raw, unallocated: income.subtract(total).raw });
  if (total.raw !== income.raw) throw new RangeError("Allocation total exceeds income (over-allocation)");
  return Object.freeze({ total: total.raw, unallocated: "0.00" });
}

export function calculateReservedEncumbrance(input: { readonly state: PaydayState; readonly allocations: readonly PaydayAllocation[] }): string {
  if (input.state === "OPEN" || input.state === "PROPOSED" || input.state === "CLOSED") return "0.00";
  let total = MoneyValue.parse("0.00");
  for (const allocation of input.allocations) {
    if (allocation.isReserved && !allocation.isRepresented) total = total.add(assertPaydayMoney(allocation.amount, "Allocation amount"));
  }
  return total.raw;
}
