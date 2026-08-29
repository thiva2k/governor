import { BudgetList } from "../../../components/budgets/budget-list";
import { getBudgetPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function BudgetsPage() {
  const budgets = await getBudgetPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">This month</p><h1>Budgets</h1><p>Usage only includes cleared spending records.</p></header><BudgetList budgets={budgets} /><section className="section-panel"><h2>Budget changes</h2><p className="quiet-copy">Category-limit editing is retained in the financial service layer and is not enabled from this deployment until its versioned write adapter is configured.</p><button disabled type="button">Edit category limits</button></section></div>;
}
