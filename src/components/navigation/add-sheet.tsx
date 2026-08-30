import Link from "next/link";

const actions = [
  { label: "Expense", href: "/transactions?kind=EXPENSE", detail: "Record an outflow" },
  { label: "Income", href: "/transactions?kind=INCOME", detail: "Record money received" },
  { label: "Impulse Purchase", href: "/impulse", detail: "Start a cooldown" },
  { label: "Transfer", href: "/transactions?kind=TRANSFER", detail: "Move money between accounts" },
] as const;

export function AddSheet() {
  return <div className="add-sheet screen-stack"><header className="page-heading"><p className="eyebrow">New financial record</p><h1>Add record</h1></header><ul className="action-list">{actions.map((action) => <li key={action.href}><Link aria-label={action.label} className="ledger-action" href={action.href}><span>{action.label}</span><small aria-hidden="true">{action.detail}</small><span aria-hidden="true" className="direction-mark">↗</span></Link></li>)}</ul></div>;
}
