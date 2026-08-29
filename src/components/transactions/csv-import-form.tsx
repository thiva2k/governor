"use client";

import { useId, useState, useTransition } from "react";

export function CsvImportForm({ accounts, action }: { readonly accounts: readonly { readonly id: string; readonly name: string }[]; readonly action: (formData: FormData) => Promise<{ readonly batchId: string }> }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const componentId = useId().replace(/[^A-Za-z0-9]/g, "");
  const [idempotencyKey, setIdempotencyKey] = useState(`csv-${componentId}`);
  const submit = (formData: FormData) => startTransition(async () => {
    setMessage(null);
    try { const result = await action(formData); setMessage(`Preview ready: ${result.batchId}. Review importable rows below.`); setIdempotencyKey(`csv-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`); }
    catch { setMessage("The CSV was not imported. Check its columns, dates, and amounts."); }
  });
  return <form action={submit} className="entry-form" encType="multipart/form-data">
    <label>Target account<select name="accountId" required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
    <label>CSV file<input accept=".csv,text/csv,text/tab-separated-values" name="file" required type="file" /></label>
    <div className="form-grid"><label>Date column<input defaultValue="Date" name="dateColumn" required type="text" /></label><label>Amount column<input defaultValue="Amount" name="amountColumn" required type="text" /></label></div>
    <label>Merchant column (optional)<input defaultValue="Merchant" name="merchantColumn" type="text" /></label>
    <label>Description column (optional)<input defaultValue="Description" name="descriptionColumn" type="text" /></label>
    <label>Reference column (optional)<input defaultValue="Reference" name="providerTransactionIdColumn" type="text" /></label>
    <input name="idempotencyKey" type="hidden" value={idempotencyKey} />
    <button disabled={pending || accounts.length === 0} type="submit">{pending ? "Parsing…" : "Preview CSV"}</button>
    {message === null ? null : <p role="status">{message}</p>}
  </form>;
}
