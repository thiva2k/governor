import { DailyCheckinForm } from "../../../components/workflows/workflow-forms";
import { CheckinSnapshot } from "../../../components/checkin/checkin-snapshot";
import { getDashboardViewModel } from "../../../lib/dashboard/dashboard-service";
import { getCheckinPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { submitDailyCheckinAction } from "../workflows/actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CheckinPage() {
  const ownerId = await authorizeSessionOwner();
  const [checkin, dashboard] = await Promise.all([getCheckinPageData(ownerId), getDashboardViewModel(ownerId)]);
  const dashboardModel = dashboard.kind === "ready" ? dashboard.model : null;
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Daily record</p><h1>Check-in</h1><p>One factual summary per local day.</p></header>{dashboardModel === null ? null : <CheckinSnapshot model={{ todaySpent: dashboardModel.todaySpent, safeToSpend: dashboardModel.safeToSpend, budgets: dashboardModel.budgets.filter((budget) => budget.name === "Transport" || budget.name === "Food Delivery"), exitFund: dashboardModel.exitFund === null || dashboardModel.exitFund.hidden ? null : { name: dashboardModel.exitFund.name, currentAmount: dashboardModel.exitFund.currentAmount ?? "0.00", targetAmount: dashboardModel.exitFund.targetAmount ?? "0.00", progress: dashboardModel.exitFund.progress ?? "0.00" } }} />} {checkin !== null ? <section className="section-panel" role="status"><h2>Today&apos;s check-in is recorded</h2><p>{checkin.followedPlan ? "You recorded that the plan was followed." : `You recorded a deviation${checkin.reason === null ? "." : `: ${checkin.reason.toLowerCase().replaceAll("_", " ")}.`}`}</p>{checkin.notes === null ? null : <p>{checkin.notes}</p>}</section> : <section className="section-panel"><h2>Did you follow today&apos;s plan?</h2><DailyCheckinForm action={submitDailyCheckinAction} /><p className="quiet-copy">A saved response is bound to today&apos;s Asia/Colombo calendar date and cannot be duplicated.</p></section>}</div>;
}
