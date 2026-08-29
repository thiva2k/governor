import Link from "next/link";

import { formatColomboDate, formatLkr } from "../../../lib/format";
import { getTransactionPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function TransactionsPage() {
  const data = await getTransactionPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Ledger</p><h1>Transactions</h1></header>
    <section className="section-panel" aria-labelledby="manual-entry"><h2 id="manual-entry">Manual entry</h2><p className="quiet-copy">Choose an entry type, then add it from the focused action flow.</p><div className="inline-actions"><Link className="primary-action" href="/add">Add record</Link><Link href="/impulse">Impulse purchase</Link></div></section>
    <section className="section-panel" aria-labelledby="import-entry"><div className="section-heading"><h2 id="import-entry">CSV import</h2><span className="status-chip">{data.latestImport?.state ?? "No imports"}</span></div><p>{data.latestImport === null ? "No CSV has been imported. Bank access remains manual in this MVP." : `Latest import: ${data.latestImport.state}.`}</p><button disabled type="button" aria-describedby="csv-note">Import CSV</button><p id="csv-note" className="quiet-copy">Import preview and commit use the existing lifecycle service; the upload adapter is not configured in this deployment.</p></section>
    <section aria-labelledby="transaction-history"><h2 id="transaction-history">History</h2>{data.transactions.length === 0 ? <p className="empty-state" role="status">No transactions have been recorded.</p> : <ul className="transaction-list">{data.transactions.map((transaction) => <li key={transaction.id}><div><strong>{transaction.kind}</strong><span>{transaction.notes ?? "No note"}</span><small>{formatColomboDate(transaction.effectiveDate)} · {transaction.state}</small></div><data value={transaction.amount}>{formatLkr(transaction.amount)}</data></li>)}</ul>}</section>
  </div>;
}
