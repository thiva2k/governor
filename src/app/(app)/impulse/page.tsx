import { formatLkr } from "../../../lib/format";
import { impulseIntentLabel } from "../../../lib/domain/impulse";
import { ImpulseCooldownForm, ImpulseDecisionForm } from "../../../components/workflows/workflow-forms";
import { getActiveCategories, getImpulsePageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { createImpulseAction, decideImpulseAction } from "../workflows/actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function formatDueAt(value: string): string {
  return new Intl.DateTimeFormat("en-LK", { timeZone: "Asia/Colombo", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default async function ImpulsePage() {
  const ownerId = await authorizeSessionOwner();
  const [impulses, categories] = await Promise.all([getImpulsePageData(ownerId), getActiveCategories(ownerId)]);
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Cooling-off control</p><h1>Impulse purchase</h1></header><section className="section-panel"><h2>Start a cooldown</h2><ImpulseCooldownForm action={createImpulseAction} categories={categories} /><p className="quiet-copy">Cooldowns are persisted online with their decision state and request key.</p></section><section aria-labelledby="active-cooldowns"><h2 id="active-cooldowns">Active and completed decisions</h2>{impulses.length === 0 ? <p className="empty-state" role="status">No impulse decisions are recorded.</p> : <ul className="transaction-list">{impulses.map((impulse) => <li key={impulse.id}><div><strong>{impulse.name}</strong><span>{impulse.reason}</span>{impulse.state === "DECISION" ? null : <small>Intent: <span>{impulseIntentLabel(impulse.intent)}</span></small>}<small>{impulse.state}</small>{impulse.state === "PENDING" || impulse.state === "EXTENDED" ? <p>Do not decide while the impulse is active.</p> : null}{impulse.state === "PENDING" || impulse.state === "EXTENDED" ? <small>Due at {formatDueAt(impulse.dueAt)}</small> : null}</div><data value={impulse.amount}>{formatLkr(impulse.amount)}</data>{impulse.state === "DECISION" ? <ImpulseDecisionForm action={decideImpulseAction} impulseId={impulse.id} intent={impulse.intent} canExtendWait={impulse.canExtendWait} version={impulse.version} /> : null}</li>)}</ul>}</section></div>;
}
