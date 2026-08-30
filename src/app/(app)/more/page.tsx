import Link from "next/link";

const entries = [
  ["Budgets", "/budgets", "Category pace and interventions"],
  ["Impulse control", "/impulse", "Cooling-off decisions"],
  ["Payday", "/payday", "Salary allocation plan"],
  ["Recurring", "/recurring", "Upcoming obligations"],
  ["Check-in", "/checkin", "Once-daily factual record"],
  ["Weekly review", "/weekly-review", "Exact weekly totals"],
  ["Accounts", "/accounts", "Manual provider status"],
  ["Settings", "/settings", "Safety and visibility"],
] as const;

export default function MorePage() {
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Governor</p><h1>More</h1></header><nav aria-label="More financial controls"><ul className="action-list">{entries.map(([label, href, detail]) => <li key={href}><Link className="ledger-action" href={href}><span>{label}</span><small aria-hidden="true">{detail}</small><span aria-hidden="true" className="direction-mark">↗</span></Link></li>)}</ul></nav><section className="section-panel"><h2>Install and help</h2><p>On iPhone, choose Share → Add to Home Screen. Notifications require browser permission and may be delayed by the device.</p></section></div>;
}
