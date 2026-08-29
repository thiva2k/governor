"use client";

import { useId, useMemo, useState, useTransition } from "react";

type Account = { readonly id: string; readonly name: string; readonly bank: string | null; readonly accountType: "SPENDING" | "SAVINGS" | "CASH" | "CREDIT" | "OTHER"; readonly currentBalance: string; readonly isSpendingAccount: boolean; readonly isSavingsAccount: boolean; readonly isProtectedSavings: boolean; readonly syncStatus: "MANUAL" | "ACTIVE" | "ERROR" | "DISCONNECTED"; readonly version: number };

const blank = { id: "", name: "", bank: "", accountType: "SAVINGS" as const, currentBalance: "0.00", isSpendingAccount: false, isSavingsAccount: true, isProtectedSavings: false, syncStatus: "MANUAL" as const, version: 0 };

export function AccountForm({ accounts, action }: { readonly accounts: readonly Account[]; readonly action: (formData: FormData) => Promise<void> }) {
  const [selected, setSelected] = useState("");
  const account = useMemo(() => accounts.find((item) => item.id === selected) ?? blank, [accounts, selected]);
  const componentId = useId().replace(/[^A-Za-z0-9]/g, "");
  const [pending, startTransition] = useTransition(); const [message, setMessage] = useState<string | null>(null); const [idempotencyKey, setIdempotencyKey] = useState(`account-${componentId}`);
  const submit = (formData: FormData) => startTransition(async () => { setMessage(null); try { await action(formData); setMessage("Account saved."); setIdempotencyKey(`account-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`); } catch { setMessage("The account was not saved. Refresh if it changed elsewhere."); } });
  return <form action={submit} className="entry-form"><label>Account<select onChange={(event) => setSelected(event.target.value)} value={selected}><option value="">New account</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {selected ? <><input name="id" type="hidden" value={account.id} /><input name="expectedVersion" type="hidden" value={account.version} /></> : null}
    <label>Account name<input defaultValue={account.name} key={`${account.id}:name`} name="name" required type="text" /></label><label>Bank<input defaultValue={account.bank ?? ""} key={`${account.id}:bank`} name="bank" type="text" /></label>
    <div className="form-grid"><label>Type<select defaultValue={account.accountType} key={`${account.id}:type`} name="accountType"><option value="SPENDING">Spending</option><option value="SAVINGS">Savings</option><option value="CASH">Cash</option><option value="CREDIT">Credit</option><option value="OTHER">Other / clearing</option></select></label><label>Manual balance<input defaultValue={account.currentBalance} key={`${account.id}:balance`} inputMode="decimal" name="currentBalance" pattern="^(?:0|[1-9]\\d*)\\.\\d{2}$" required type="text" /></label></div>
    <label><input defaultChecked={account.isSpendingAccount} key={`${account.id}:spending`} name="isSpendingAccount" type="checkbox" value="true" /> Spending account</label>
    <label><input defaultChecked={account.isSavingsAccount} key={`${account.id}:savings`} name="isSavingsAccount" type="checkbox" value="true" /> Savings account</label>
    <label><input defaultChecked={account.isProtectedSavings} key={`${account.id}:protected`} name="isProtectedSavings" type="checkbox" value="true" /> Protected savings</label>
    <label>Provider status<select defaultValue={account.syncStatus === "DISCONNECTED" ? "DISCONNECTED" : "MANUAL"} key={`${account.id}:status`} name="syncStatus"><option value="MANUAL">Manual</option><option value="DISCONNECTED">Disconnected</option></select></label>
    <input name="idempotencyKey" type="hidden" value={idempotencyKey} /><button disabled={pending} type="submit">{pending ? "Saving…" : "Save account"}</button>{message === null ? null : <p role="status">{message}</p>}</form>;
}
