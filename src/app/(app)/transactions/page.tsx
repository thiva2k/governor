import { CsvImportForm } from "../../../components/transactions/csv-import-form";
import { TransactionEntryForm } from "../../../components/transactions/transaction-entry-form";
import { commitCsvImportAction, createManualTransactionAction, decideCsvImportConflictAction, previewCsvImportAction } from "./actions";
import { formatColomboDate, formatLkr } from "../../../lib/format";
import { getTransactionPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const kinds = ["EXPENSE", "INCOME", "TRANSFER"] as const;

export default async function TransactionsPage({ searchParams }: { readonly searchParams: Promise<{ readonly kind?: string }> }) {
  const [data, query] = await Promise.all([getTransactionPageData(await authorizeSessionOwner()), searchParams]);
  const initialKind = kinds.includes(query.kind as (typeof kinds)[number]) ? query.kind as (typeof kinds)[number] : "EXPENSE";
  const latestImport = data.latestImport;
  const importPanel = latestImport === null ? <p className="quiet-copy">Upload a CSV with Date and Amount columns to create a reviewable import batch.</p> : <div className="import-review"><h3>Latest preview</h3><ul className="compact-list">{latestImport.rows.map((row) => <li key={row.id}><span>{formatColomboDate(row.effectiveDate)} · {row.merchant ?? row.description ?? "Unlabelled"}<small>{row.state}</small></span><strong>{formatLkr(row.amount)}</strong>{row.state === "CONFLICT" && !row.userLocked ? <form action={decideCsvImportConflictAction}><input name="batchId" type="hidden" value={latestImport.id} /><input name="rowId" type="hidden" value={row.id} /><input name="expectedVersion" type="hidden" value={row.version} /><input name="idempotencyKey" type="hidden" value={`import-conflict-${row.id}-${row.version}`} /><select aria-label={`Decision for ${row.id}`} name="decision"><option value="skip">Skip</option><option value="keep_existing">Keep existing</option><option value="merge_metadata">Merge metadata</option><option value="replace">Replace</option></select><button type="submit">Resolve</button></form> : null}</li>)}</ul>{latestImport.state === "REVIEWING" ? <form action={commitCsvImportAction}><input name="batchId" type="hidden" value={latestImport.id} /><input name="expectedVersion" type="hidden" value={latestImport.version} /><input name="idempotencyKey" type="hidden" value={`import-commit-${latestImport.id}-${latestImport.version}`} />{latestImport.rows.filter((row) => row.state === "PARSED" || row.state === "USER_LOCKED").map((row) => <input key={row.id} name="rowId" type="hidden" value={row.id} />)}<button disabled={!latestImport.rows.some((row) => row.state === "PARSED" || row.state === "USER_LOCKED")} type="submit">Commit importable rows</button></form> : null}</div>;
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Ledger</p><h1>Transactions</h1></header>
    <section className="section-panel" aria-labelledby="manual-entry"><h2 id="manual-entry">Manual entry</h2><TransactionEntryForm accounts={data.accounts} categories={data.categories} initialKind={initialKind} action={createManualTransactionAction} /></section>
    <section className="section-panel" aria-labelledby="import-entry"><div className="section-heading"><h2 id="import-entry">CSV import</h2><span className="status-chip">{latestImport?.state ?? "No imports"}</span></div><CsvImportForm accounts={data.accounts} action={previewCsvImportAction} />{importPanel}</section>
    <section aria-labelledby="transaction-history"><h2 id="transaction-history">History</h2>{data.transactions.length === 0 ? <p className="empty-state" role="status">No transactions have been recorded.</p> : <ul className="transaction-list">{data.transactions.map((transaction) => <li key={transaction.id}><div><strong>{transaction.kind}</strong><span>{transaction.merchant ?? transaction.notes ?? "No note"}</span><small>{formatColomboDate(transaction.effectiveDate)} · {transaction.state}</small></div><data value={transaction.amount}>{formatLkr(transaction.amount)}</data></li>)}</ul>}</section>
  </div>;
}
