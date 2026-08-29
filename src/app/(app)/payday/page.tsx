import { formatColomboDate, formatLkr } from "../../../lib/format";
import { PaydayAdvanceForm, PaydayAllocationEditorForm, PaydayConfirmationForm, PaydayProposalForm } from "../../../components/workflows/workflow-forms";
import { getPaydayPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { advancePaydayCycleAction, confirmPaydayAllocationsAction, editPaydayAllocationsAction, proposePaydayAction } from "../workflows/actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function PaydayPage() {
  const cycles = await getPaydayPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Salary planning</p><h1>Payday</h1><p>No bank payment is initiated from this screen.</p></header><section className="section-panel"><h2>Record salary proposal</h2><PaydayProposalForm action={proposePaydayAction} /></section>{cycles.length === 0 ? <p className="empty-state" role="status">No salary cycle has been recorded.</p> : cycles.map((cycle) => <section className="section-panel" key={cycle.id}><div className="section-heading"><h2>{formatColomboDate(cycle.paydayDate)}</h2><span className="status-chip">{cycle.state}</span></div><p className="money-inline">{formatLkr(cycle.incomeAmount)} received</p><ul className="compact-list">{cycle.allocations.map((allocation) => <li key={allocation.id}><span>{allocation.name}{allocation.isReserved ? <small>Reserved</small> : null}</span><strong>{formatLkr(allocation.amount)}</strong></li>)}</ul>{cycle.state === "PROPOSED" ? <><PaydayAllocationEditorForm action={editPaydayAllocationsAction} cycleId={cycle.id} version={cycle.version} allocations={cycle.allocations} />{cycle.allocations.length > 0 ? <PaydayConfirmationForm action={confirmPaydayAllocationsAction} cycleId={cycle.id} version={cycle.version} /> : null}</> : null}{cycle.state === "CONFIRMED" ? <PaydayAdvanceForm action={advancePaydayCycleAction} cycleId={cycle.id} version={cycle.version} event="allocation_posted" /> : null}{cycle.state === "ALLOCATED" ? <PaydayAdvanceForm action={advancePaydayCycleAction} cycleId={cycle.id} version={cycle.version} event="allocation_effective" /> : null}</section>)}</div>;
}
