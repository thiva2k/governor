import { formatLkr } from "../../lib/format";

export interface BudgetListItem {
  readonly id: string;
  readonly name: string;
  readonly limitAmount: string;
  readonly spentAmount: string;
  readonly priority: boolean;
}

function difference(spent: string, limit: string): string {
  const cents = (value: string) => {
    const [whole, fraction] = value.split(".");
    return BigInt(`${whole}${fraction}`);
  };
  const value = cents(spent) - cents(limit);
  const sign = value < 0n ? "-" : "";
  const absolute = (value < 0n ? -value : value).toString().padStart(3, "0");
  return `${sign}${absolute.slice(0, -2)}.${absolute.slice(-2)}`;
}

export function BudgetList({ budgets }: { readonly budgets: readonly BudgetListItem[] }) {
  if (budgets.length === 0) return <p className="empty-state" role="status">No budgets are configured. Add a category limit in Settings.</p>;
  return <ul className="budget-list">{budgets.map((budget) => {
    const delta = difference(budget.spentAmount, budget.limitAmount);
    const exceeded = !delta.startsWith("-") && delta !== "0.00";
    return <li className={budget.priority ? "budget-row priority-row" : "budget-row"} key={budget.id}>
      <div><h2>{budget.name}</h2>{budget.priority ? <p className="priority-label">Priority category</p> : null}</div>
      <p>{formatLkr(budget.spentAmount)} of {formatLkr(budget.limitAmount)}</p>
      <p className={exceeded ? "attention-copy" : "quiet-copy"}>{exceeded ? `Budget exceeded by ${formatLkr(delta)}.` : `${formatLkr(delta.slice(1))} remaining.`}</p>
    </li>;
  })}</ul>;
}
