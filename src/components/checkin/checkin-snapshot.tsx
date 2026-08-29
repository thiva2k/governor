import { formatLkr } from "../../lib/format";

export interface CheckinSnapshotModel {
  readonly todaySpent: string;
  readonly safeToSpend: string;
  readonly budgets: readonly { readonly name: string; readonly spentAmount: string; readonly limitAmount: string }[];
  readonly exitFund: { readonly name: string; readonly currentAmount: string; readonly targetAmount: string; readonly progress: string } | null;
}

export function CheckinSnapshot({ model }: { readonly model: CheckinSnapshotModel }) {
  const category = (name: string) => model.budgets.find((budget) => budget.name === name);
  const foodDelivery = category("Food Delivery");
  const transport = category("Transport");
  return (
    <section aria-labelledby="checkin-snapshot-title" className="section-panel checkin-snapshot">
      <div className="section-heading"><div><p className="eyebrow">Derived from cleared records</p><h2 id="checkin-snapshot-title">Today&apos;s snapshot</h2></div></div>
      <dl className="checkin-facts">
        <div><dt>Spent today</dt><dd>{formatLkr(model.todaySpent)}</dd></div>
        <div><dt>Safe to spend now</dt><dd>{formatLkr(model.safeToSpend)}</dd></div>
      </dl>
      <div className="checkin-budgets" aria-label="Check-in category budgets">
        <p className="eyebrow">Category pace</p>
        {foodDelivery === undefined ? <p className="quiet-copy">Food Delivery: no active budget.</p> : <p>Food Delivery: {formatLkr(foodDelivery.spentAmount)} / {formatLkr(foodDelivery.limitAmount)}</p>}
        {transport === undefined ? <p className="quiet-copy">Transport: no active budget.</p> : <p>Transport: {formatLkr(transport.spentAmount)} / {formatLkr(transport.limitAmount)}</p>}
      </div>
      {model.exitFund === null ? <p className="quiet-copy">No savings snapshot is shown while protected savings is hidden.</p> : <p>Savings: {model.exitFund.name}: {formatLkr(model.exitFund.currentAmount)} / {formatLkr(model.exitFund.targetAmount)} ({model.exitFund.progress}%)</p>}
    </section>
  );
}
