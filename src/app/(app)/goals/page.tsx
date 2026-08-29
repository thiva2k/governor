import { formatLkr } from "../../../lib/format";
import { getGoalPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function GoalsPage() {
  const goals = await getGoalPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Protected savings</p><h1>Goals</h1></header>{goals.length === 0 ? <p className="empty-state" role="status">No savings goals are configured.</p> : goals.map((goal) => <section className="section-panel" key={goal.id}><div className="section-heading"><h2>{goal.name}</h2><span className="status-chip">{goal.state}</span></div><p className="money-inline">{formatLkr(goal.currentAmount)} of {formatLkr(goal.targetAmount)}</p><h3>Milestones</h3><ul className="compact-list">{goal.milestones.map((milestone) => <li key={milestone.id}><span>{formatLkr(milestone.amount)}</span><strong>{milestone.state}</strong></li>)}</ul><button disabled type="button">Confirm eligible milestone</button><p className="quiet-copy">Milestones require an explicit, versioned confirmation. This deployment keeps confirmation read-only until its CAS write adapter is configured.</p></section>)}</div>;
}
