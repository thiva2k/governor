import { formatColomboDate, formatLkr } from "../../../lib/format";
import { getRecurringPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function RecurringPage() {
  const data = await getRecurringPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Obligations</p><h1>Recurring</h1></header><div className="fact-grid"><section><p className="eyebrow">Next 7 days</p><strong>{formatLkr(data.next7Days)}</strong></section><section><p className="eyebrow">Next 30 days</p><strong>{formatLkr(data.next30Days)}</strong></section></div>{data.recurring.length === 0 ? <p className="empty-state" role="status">No recurring obligations have been recorded.</p> : <ul className="recurring-list">{data.recurring.map((item) => <li key={item.id}><div><h2>{item.name}</h2><p>{item.priority.toLowerCase()} · due day {item.dueDay}</p>{item.occurrences.map((occurrence) => <small key={occurrence.id}>{formatColomboDate(occurrence.dueDate)} · {occurrence.state}</small>)}</div><strong>{formatLkr(item.amount)}</strong></li>)}</ul>}<section className="section-panel"><h2>Manage obligations</h2><button disabled type="button">Create or update obligation</button><p className="quiet-copy">This versioned mutation is retained in the recurring service but is disabled until its persistence adapter is configured.</p></section></div>;
}
