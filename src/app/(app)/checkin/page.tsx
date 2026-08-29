import { getCheckinPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CheckinPage() {
  const checkin = await getCheckinPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Daily record</p><h1>Check-in</h1><p>One factual summary per local day.</p></header>{checkin !== null ? <section className="section-panel" role="status"><h2>Today&apos;s check-in is recorded</h2><p>{checkin.followedPlan ? "You recorded that the plan was followed." : `You recorded a deviation${checkin.reason === null ? "." : `: ${checkin.reason.toLowerCase().replaceAll("_", " ")}.`}`}</p>{checkin.notes === null ? null : <p>{checkin.notes}</p>}</section> : <section className="section-panel"><h2>Did you follow today&apos;s plan?</h2><fieldset disabled><legend>Plan outcome</legend><label><input name="followedPlan" type="radio" value="yes" /> Yes</label><label><input name="followedPlan" type="radio" value="no" /> No</label><label>Reason if no<select name="reason"><option>Unexpected expense</option><option>Impulse purchase</option><option>Transport</option><option>Food</option><option>Emergency</option><option>Other</option></select></label><label>Optional note<textarea name="notes" /></label><button type="button">Save check-in</button></fieldset><p className="quiet-copy">The daily check-in service requires a persisted local routine schedule. This deployment has no routine schedule configured, so the write remains disabled rather than inventing one.</p></section>}</div>;
}
