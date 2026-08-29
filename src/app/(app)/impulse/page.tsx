import { formatLkr } from "../../../lib/format";
import { getImpulsePageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ImpulsePage() {
  const impulses = await getImpulsePageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Cooling-off control</p><h1>Impulse purchase</h1></header><section className="section-panel"><h2>Start a cooldown</h2><fieldset disabled><label>Item<input name="item" type="text" /></label><label>Price<input name="price" inputMode="decimal" type="text" /></label><label>Reason<textarea name="reason" /></label><label>Classification<select name="classification"><option>Discretionary</option><option>Essential</option></select></label><button type="button">Start cooldown</button></fieldset><p className="quiet-copy">The accepted cooldown state machine is available, but this deployment has no configured online write adapter. No local or offline purchase record is created.</p></section><section aria-labelledby="active-cooldowns"><h2 id="active-cooldowns">Active and completed decisions</h2>{impulses.length === 0 ? <p className="empty-state" role="status">No impulse decisions are recorded.</p> : <ul className="transaction-list">{impulses.map((impulse) => <li key={impulse.id}><div><strong>{impulse.name}</strong><span>{impulse.reason}</span><small>{impulse.state}</small></div><data value={impulse.amount}>{formatLkr(impulse.amount)}</data></li>)}</ul>}</section></div>;
}
