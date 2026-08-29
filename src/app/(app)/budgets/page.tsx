import { BudgetList } from "../../../components/budgets/budget-list";
import { BudgetLimitForm } from "../../../components/workflows/workflow-forms";
import { getBudgetPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { updateBudgetLimitAction } from "../workflows/actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function BudgetsPage() {
  const budgets = await getBudgetPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">This month</p><h1>Budgets</h1><p>Usage only includes cleared spending records.</p></header><BudgetList budgets={budgets} /><section className="section-panel"><h2>Budget changes</h2><p className="quiet-copy">Limits are owner-scoped. A retry with the same request key does not create another change.</p>{budgets.length === 0 ? <p className="empty-state" role="status">No active budgets are available to update.</p> : budgets.map((budget) => <section key={budget.id}><h3>{budget.name}</h3><BudgetLimitForm action={updateBudgetLimitAction} budgetId={budget.id} currentLimit={budget.limitAmount} version={budget.version} /></section>)}</section></div>;
}
