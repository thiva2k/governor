import { DailyCheckinForm } from "../../../components/workflows/workflow-forms";
import { getCheckinPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { submitDailyCheckinAction } from "../workflows/actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CheckinPage() {
  const checkin = await getCheckinPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Daily record</p><h1>Check-in</h1><p>One factual summary per local day.</p></header>{checkin !== null ? <section className="section-panel" role="status"><h2>Today&apos;s check-in is recorded</h2><p>{checkin.followedPlan ? "You recorded that the plan was followed." : `You recorded a deviation${checkin.reason === null ? "." : `: ${checkin.reason.toLowerCase().replaceAll("_", " ")}.`}`}</p>{checkin.notes === null ? null : <p>{checkin.notes}</p>}</section> : <section className="section-panel"><h2>Did you follow today&apos;s plan?</h2><DailyCheckinForm action={submitDailyCheckinAction} /><p className="quiet-copy">A saved response is bound to today&apos;s Asia/Colombo calendar date and cannot be duplicated.</p></section>}</div>;
}
