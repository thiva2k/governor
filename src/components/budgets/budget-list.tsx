import { BudgetCard, type BudgetCardData } from "./budget-card";

export type BudgetListItem = BudgetCardData;

export function BudgetList({ budgets }: { readonly budgets: readonly BudgetListItem[] }) {
  if (budgets.length === 0) return <p className="empty-state" role="status">No budgets are configured. Add a category limit in Settings.</p>;
  return <ul className="budget-list">{budgets.map((budget) => <BudgetCard budget={budget} key={budget.id} />)}</ul>;
}
