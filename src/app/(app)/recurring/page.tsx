import { formatColomboDate, formatLkr } from "../../../lib/format";
import { RecurringExpenseForm, RecurringOccurrenceForm } from "../../../components/workflows/workflow-forms";
import { getActiveCategories, getRecurringPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { recordRecurringOccurrenceAction, saveRecurringExpenseAction } from "../workflows/actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function RecurringPage() {
  const ownerId = await authorizeSessionOwner();
  const [data, categories] = await Promise.all([getRecurringPageData(ownerId), getActiveCategories(ownerId)]);
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Obligations</p><h1>Recurring</h1></header><div className="fact-grid"><section><p className="eyebrow">Next 7 days</p><strong>{formatLkr(data.next7Days)}</strong></section><section><p className="eyebrow">Next 30 days</p><strong>{formatLkr(data.next30Days)}</strong></section></div>{data.recurring.length === 0 ? <p className="empty-state" role="status">No recurring obligations have been recorded.</p> : <ul className="recurring-list">{data.recurring.map((item) => <li key={item.id}><div><h2>{item.name}</h2><p>{item.priority.toLowerCase()} · due day {item.dueDay}</p></div><strong>{formatLkr(item.amount)}</strong>{item.occurrences.map((occurrence) => <section className="recurring-occurrence" key={occurrence.id}><small>{formatColomboDate(occurrence.dueDate)} · {occurrence.state}</small><RecurringOccurrenceForm action={recordRecurringOccurrenceAction} occurrenceId={occurrence.id} version={occurrence.version} state={occurrence.state} /></section>)}<RecurringExpenseForm action={saveRecurringExpenseAction} categories={categories} expense={item} /></li>)}</ul>}<section className="section-panel"><h2>Manage obligations</h2><RecurringExpenseForm action={saveRecurringExpenseAction} categories={categories} /></section></div>;
}
