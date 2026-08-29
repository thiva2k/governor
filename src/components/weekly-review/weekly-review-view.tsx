import { formatColomboDate, formatLkr } from "../../lib/format";
import type { WeeklyReviewModel } from "../../lib/checkin/weekly-review";

export function WeeklyReviewView({ review }: { readonly review: WeeklyReviewModel }) {
  return <div className="screen-stack">
    <header className="page-heading"><p className="eyebrow">Week of {formatColomboDate(review.weekStart)}</p><h1>Weekly review</h1></header>
    <dl className="review-totals">
      <div><dt>Income</dt><dd>{formatLkr(review.income)}</dd></div>
      <div><dt>Spent</dt><dd>{formatLkr(review.spent)}</dd></div>
      <div><dt>Retained</dt><dd>{formatLkr(review.saved)}</dd></div>
      <div><dt>Impulse avoided</dt><dd>{formatLkr(review.impulseAvoided)}</dd></div>
    </dl>
    <section className="section-panel" aria-labelledby="weekly-insights"><h2 id="weekly-insights">Supported findings</h2><ul className="insight-list">{review.insights.map((insight) => <li key={insight}>{insight}</li>)}</ul></section>
    <section className="section-panel" aria-labelledby="review-categories"><h2 id="review-categories">Category totals</h2>{review.categoryTotals.length === 0 ? <p>No category totals were recorded this week.</p> : <dl className="category-totals">{review.categoryTotals.map((category) => <div key={category.name}><dt>{category.name}</dt><dd>{formatLkr(category.amount)}</dd></div>)}</dl>}</section>
  </div>;
}
