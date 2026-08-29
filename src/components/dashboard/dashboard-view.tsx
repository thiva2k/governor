import Link from "next/link";

import { formatLkr } from "../../lib/format";

export interface DashboardViewModel {
  readonly safeToSpend: string;
  readonly moneyAvoided: string;
  readonly upcoming: { readonly next7Days: string; readonly next30Days: string };
  readonly budgets: readonly { readonly id: string; readonly name: string; readonly limitAmount: string; readonly spentAmount: string; readonly priority: boolean }[];
  readonly exitFund: { readonly hidden: boolean; readonly name: string; readonly currentAmount?: string; readonly progress?: string; readonly nextMilestone: string | null } | null;
  readonly intervention: string | null;
}

export function DashboardView({ model }: { readonly model: DashboardViewModel }) {
  return (
    <div className="screen-stack">
      <header className="page-heading">
        <p className="eyebrow">Governor</p>
        <h1>Today&apos;s position</h1>
      </header>
      <section aria-labelledby="safe-to-spend-title" className="safe-hero">
        <p className="eyebrow">Until next salary</p>
        <h2 id="safe-to-spend-title">Safe to spend</h2>
        <data className="money-display" value={model.safeToSpend}>{formatLkr(model.safeToSpend)}</data>
        <p>Derived availability until next salary</p>
      </section>
      {model.intervention === null ? null : <p className="fact-notice" role="status">{model.intervention}</p>}
      <section aria-labelledby="exit-fund-title" className="section-panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Protected savings</p>
            <h2 id="exit-fund-title">{model.exitFund?.name ?? "Exit Fund"}</h2>
          </div>
          <Link href="/goals">Review</Link>
        </div>
        {model.exitFund?.hidden ? <p>Protected balance is hidden</p> : model.exitFund === null ? <p>No protected savings goal is configured.</p> : <p className="money-inline">{formatLkr(model.exitFund.currentAmount ?? "0.00")}</p>}
      </section>
      <section aria-labelledby="budget-overview-title" className="section-panel">
        <div className="section-heading"><h2 id="budget-overview-title">Priority budgets</h2><Link href="/budgets">All budgets</Link></div>
        {model.budgets.length === 0 ? <p>No active budgets are available yet.</p> : <ul className="compact-list">{model.budgets.map((budget) => <li className={budget.priority ? "priority-row" : ""} key={budget.id}><span>{budget.name}{budget.priority ? <small>Priority</small> : null}</span><strong>{formatLkr(budget.spentAmount)} / {formatLkr(budget.limitAmount)}</strong></li>)}</ul>}
      </section>
      <div className="fact-grid" aria-label="Financial facts">
        <section><p className="eyebrow">Money avoided</p><strong>{formatLkr(model.moneyAvoided)}</strong><Link href="/impulse">Impulse decisions</Link></section>
        <section><p className="eyebrow">Upcoming 7 / 30 days</p><strong>{formatLkr(model.upcoming.next7Days)} / {formatLkr(model.upcoming.next30Days)}</strong><Link href="/recurring">Obligations</Link></section>
      </div>
      <Link className="primary-action" href="/impulse">Pause an impulse purchase</Link>
    </div>
  );
}
