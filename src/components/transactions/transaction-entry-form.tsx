"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";

type Account = { readonly id: string; readonly name: string };
type Category = { readonly id: string; readonly name: string };
type Kind = "EXPENSE" | "INCOME" | "TRANSFER";

function colomboLocalDate(now = new Date()): string {
  const fields = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const value = (part: Intl.DateTimeFormatPartTypes) => fields.find((field) => field.type === part)?.value;
  const year = value("year");
  const month = value("month");
  const day = value("day");
  if (year === undefined || month === undefined || day === undefined) throw new RangeError("Asia/Colombo local date is unavailable");
  return `${year}-${month}-${day}`;
}

export function TransactionEntryForm({ accounts, categories, initialKind, action }: { readonly accounts: readonly Account[]; readonly categories: readonly Category[]; readonly initialKind: Kind; readonly action: (formData: FormData) => Promise<{ readonly duplicate: boolean }> }) {
  const [kind, setKind] = useState<Kind>(initialKind);
  const componentId = useId().replace(/[^A-Za-z0-9]/g, "");
  const [idempotencyKey, setIdempotencyKey] = useState(`manual-${componentId}`);
  const effectiveDateRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (effectiveDateRef.current !== null) effectiveDateRef.current.value = colomboLocalDate();
  }, []);
  const submit = (formData: FormData) => startTransition(async () => {
    setMessage(null);
    try {
      const result = await action(formData);
      setMessage(result.duplicate ? "This record was already saved." : "Record saved.");
      setIdempotencyKey(`manual-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`);
    } catch { setMessage("The record was not saved. Check the fields and refresh if the account changed."); }
  });
  return <form action={submit} className="entry-form">
    <label>Type<select aria-label="Type" name="kind" onChange={(event) => setKind(event.target.value as Kind)} value={kind}><option value="EXPENSE">Expense</option><option value="INCOME">Income</option><option value="TRANSFER">Transfer</option></select></label>
    <label>Amount<input inputMode="decimal" name="amount" pattern="^(?:0|[1-9]\\d*)\\.\\d{2}$" placeholder="0.00" required type="text" /></label>
    <label>Date<input name="effectiveDate" ref={effectiveDateRef} required type="date" /></label>
    <label>{kind === "TRANSFER" ? "From account" : "Account"}<select aria-label={kind === "TRANSFER" ? "From account" : "Account"} name="accountId" required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
    {kind === "TRANSFER" ? <label>To account<select aria-label="To account" name="counterAccountId" required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label> : null}
    {kind === "EXPENSE" ? <label>Category<select name="categoryId"><option value="">Uncategorized</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label> : null}
    <label>Merchant<input maxLength={200} name="merchant" type="text" /></label>
    <label>Note<input maxLength={500} name="notes" type="text" /></label>
    <input name="idempotencyKey" type="hidden" value={idempotencyKey} />
    <button disabled={pending || accounts.length === 0} type="submit">{pending ? "Saving…" : `Save ${kind.toLowerCase()}`}</button>
    {message === null ? null : <p role="status">{message}</p>}
  </form>;
}
