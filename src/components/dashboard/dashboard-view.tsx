import Link from "next/link";

import { BudgetCard, type BudgetCardData } from "../budgets/budget-card";
import { formatLkr } from "../../lib/format";

export interface DashboardViewModel {
  readonly todaySpent: string;
  readonly safeToSpend: string;
  readonly moneyAvoided: string;
  readonly upcoming: { readonly next7Days: string; readonly next30Days: string };
  readonly budgets: readonly BudgetCardData[];
  readonly exitFund: { readonly hidden: boolean; readonly name: string; readonly currentAmount?: string; readonly targetAmount?: string; readonly progress?: string; readonly nextMilestone: string | null } | null;
  readonly intervention: string | null;
}

export function DashboardView({ model }: { readonly model: DashboardViewModel }) {
  return (
    <div className="dashboard-stack screen-stack">
      <header className="page-heading">
        <p className="eyebrow">Governor</p>
        <h1>Today&apos;s position</h1>
        <p>{formatLkr(model.todaySpent)} spent today</p>
      </header>
      <section aria-label="Safe to spend" className="dashboard-instrument">
        <p className="eyebrow">Until next salary</p>
        <h2 id="safe-to-spend-title">Safe to spend</h2>
        <data className="instrument-value money-display" value={model.safeToSpend}>{formatLkr(model.safeToSpend)}</data>
        <p>Derived availability until next salary</p>
      </section>
      {model.intervention === null ? null : <p className="intervention-strip" role="status">{model.intervention}</p>}
      <section aria-labelledby="exit-fund-title" className="ledger-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Protected savings</p>
            <h2 id="exit-fund-title">{model.exitFund?.name ?? "Exit Fund"}</h2>
          </div>
          <Link href="/goals">Review</Link>
        </div>
        {model.exitFund?.hidden ? <p>Protected balance is hidden</p> : model.exitFund === null ? <p>No protected savings goal is configured.</p> : (
          <div className="goal-progress">
            <p className="money-inline">{formatLkr(model.exitFund.currentAmount ?? "0.00")} of {formatLkr(model.exitFund.targetAmount ?? "0.00")}</p>
            <progress aria-label={`${model.exitFund.name} progress`} aria-valuemax={100} aria-valuemin={0} aria-valuenow={Number(model.exitFund.progress ?? "0.00")} aria-valuetext={`${model.exitFund.progress ?? "0.00"}% complete`} className="goal-progress-bar" max={100} value={Number(model.exitFund.progress ?? "0.00")} />
            <p className="progress-copy">{model.exitFund.progress ?? "0.00"}% complete</p>
            {model.exitFund.nextMilestone === null ? <p>All milestones are recorded.</p> : <p>Next milestone: {formatLkr(model.exitFund.nextMilestone)}</p>}
          </div>
        )}
      </section>
      <section aria-labelledby="budget-overview-title" className="ledger-section">
        <div className="section-heading"><h2 id="budget-overview-title">Priority budgets</h2><Link href="/budgets">All budgets</Link></div>
        {model.budgets.length === 0 ? <p>No active budgets are available yet.</p> : <ul className="compact-list budget-card-list">{model.budgets.map((budget) => <BudgetCard budget={budget} amountSeparator="/" headingLevel="h3" key={budget.id} />)}</ul>}
      </section>
      <div className="retained-facts" aria-label="Financial facts">
        <section><p className="eyebrow">MONEY YOU DIDN’T SPEND</p><strong>{formatLkr(model.moneyAvoided)}</strong><Link href="/impulse">Impulse decisions</Link></section>
        <section><p className="eyebrow">Upcoming 7 / 30 days</p><strong>{formatLkr(model.upcoming.next7Days)} / {formatLkr(model.upcoming.next30Days)}</strong><Link href="/recurring">Obligations</Link></section>
      </div>
      <Link className="impulse-action primary-action" href="/impulse">Pause an impulse purchase</Link>
    </div>
  );
}
