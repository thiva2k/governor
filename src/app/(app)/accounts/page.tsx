import { AccountForm } from "../../../components/accounts/account-form";
import { saveAccountAction } from "./actions";
import { formatLkr } from "../../../lib/format";
import { getAccountsPageData } from "../../../lib/feature/page-data";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AccountsPage() {
  const accounts = await getAccountsPageData(await authorizeSessionOwner());
  return <div className="screen-stack"><header className="page-heading"><p className="eyebrow">Manual provider status</p><h1>Accounts</h1><p>No full account credentials are stored.</p></header>{accounts.length === 0 ? <p className="empty-state" role="status">No accounts have been configured.</p> : <ul className="account-list">{accounts.map((account) => <li key={account.id}><div><h2>{account.name}</h2><p>{account.bank ?? "Manual account"} · {account.syncStatus.toLowerCase()}</p><small>{account.isProtectedSavings ? "Protected savings — excluded from safe-to-spend" : account.isSpendingAccount ? "Spending account" : account.accountType.toLowerCase()}</small></div><data value={account.currentBalance}>{formatLkr(account.currentBalance)}</data></li>)}</ul>}<section className="section-panel"><h2>Manage account</h2><AccountForm accounts={accounts} action={saveAccountAction} /><p className="quiet-copy">Accounts use manual provider status only. Bank credentials are never collected.</p></section></div>;
}
