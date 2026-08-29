import { formatColomboDate, formatLkr } from "../../../lib/format";
import { getPaydayPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function PaydayPage() {
  const cycles = await getPaydayPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Salary planning</p><h1>Payday</h1><p>No bank payment is initiated from this screen.</p></header>{cycles.length === 0 ? <p className="empty-state" role="status">No salary cycle has been recorded.</p> : cycles.map((cycle) => <section className="section-panel" key={cycle.id}><div className="section-heading"><h2>{formatColomboDate(cycle.paydayDate)}</h2><span className="status-chip">{cycle.state}</span></div><p className="money-inline">{formatLkr(cycle.incomeAmount)} received</p><ul className="compact-list">{cycle.allocations.map((allocation) => <li key={allocation.id}><span>{allocation.name}{allocation.isReserved ? <small>Reserved</small> : null}</span><strong>{formatLkr(allocation.amount)}</strong></li>)}</ul><button disabled type="button">Confirm allocation proposal</button><p className="quiet-copy">Allocation confirmation stays disabled until the persisted CAS adapter is connected; it never creates a bank payment.</p></section>)}</div>;
}
