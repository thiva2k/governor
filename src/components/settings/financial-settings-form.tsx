"use client";

import { useId, useState, useTransition } from "react";

type Settings = {
  readonly version: number;
  readonly monthlyIncome: string;
  readonly monthlySavingsTarget: string;
  readonly safetyBuffer: string;
  readonly emergencyThreshold: string;
  readonly cooldownRules: unknown;
  readonly notificationPreferences: unknown;
};

type Budget = { readonly id: string; readonly name: string; readonly limitAmount: string; readonly version: number };
type Preferences = { readonly dailySummary: boolean; readonly weeklyReview: boolean; readonly budgetInterventions: boolean };

function preferencesFrom(value: unknown): Preferences {
  if (typeof value !== "object" || value === null) return { dailySummary: false, weeklyReview: false, budgetInterventions: false };
  const source = value as Record<string, unknown>;
  return { dailySummary: source.dailySummary === true, weeklyReview: source.weeklyReview === true, budgetInterventions: source.budgetInterventions === true };
}

export function FinancialSettingsForm({ settings, budgets, action }: { readonly settings: Settings; readonly budgets: readonly Budget[]; readonly action: (formData: FormData) => Promise<void> }) {
  const [preferences, setPreferences] = useState(() => preferencesFrom(settings.notificationPreferences));
  const componentId = useId().replace(/[^A-Za-z0-9]/g, "");
  const [idempotencyKey, setIdempotencyKey] = useState(`settings-${componentId}`);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const submit = (formData: FormData) => startTransition(async () => {
    setMessage(null);
    formData.set("notificationPreferences", JSON.stringify(preferences));
    try { await action(formData); setMessage("Financial preferences saved."); setIdempotencyKey(`settings-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`); } catch { setMessage("Could not save: refresh if settings changed elsewhere."); }
  });
  const toggle = (key: keyof Preferences) => setPreferences((current) => ({ ...current, [key]: !current[key] }));
  return <form action={submit} className="entry-form"><input name="expectedVersion" type="hidden" value={settings.version} /><input name="idempotencyKey" type="hidden" value={idempotencyKey} /><input name="notificationPreferences" type="hidden" value={JSON.stringify(preferences)} />
    <label>Monthly income<input defaultValue={settings.monthlyIncome} inputMode="decimal" name="monthlyIncome" pattern="^(?:0|[1-9]\\d*)\\.\\d{2}$" required type="text" /></label>
    <label>Monthly savings target<input defaultValue={settings.monthlySavingsTarget} inputMode="decimal" name="monthlySavingsTarget" pattern="^(?:0|[1-9]\\d*)\\.\\d{2}$" required type="text" /></label>
    <label>Safety buffer<input defaultValue={settings.safetyBuffer} inputMode="decimal" name="safetyBuffer" pattern="^(?:0|[1-9]\\d*)\\.\\d{2}$" required type="text" /></label>
    <label>Emergency reserve<input defaultValue={settings.emergencyThreshold} inputMode="decimal" name="emergencyThreshold" pattern="^(?:0|[1-9]\\d*)\\.\\d{2}$" required type="text" /></label>
    <label>Cooldown policy (JSON)<textarea defaultValue={JSON.stringify(settings.cooldownRules)} name="cooldownRules" required rows={7} /></label>
    <fieldset><legend>Notifications</legend><label><input checked={preferences.dailySummary} onChange={() => toggle("dailySummary")} type="checkbox" /> Daily summary</label><label><input checked={preferences.weeklyReview} onChange={() => toggle("weeklyReview")} type="checkbox" /> Weekly review</label><label><input checked={preferences.budgetInterventions} onChange={() => toggle("budgetInterventions")} type="checkbox" /> Budget interventions</label></fieldset>
    <fieldset><legend>Category defaults</legend>{budgets.length === 0 ? <p className="quiet-copy">No active category budgets to edit.</p> : budgets.map((budget) => <label key={budget.id}>{budget.name}<input name="budgetId" type="hidden" value={budget.id} /><input name="budgetVersion" type="hidden" value={budget.version} /><input defaultValue={budget.limitAmount} inputMode="decimal" name="budgetLimit" pattern="^(?:0|[1-9]\\d*)\\.\\d{2}$" required type="text" /></label>)}</fieldset>
    <button disabled={pending} type="submit">{pending ? "Saving…" : "Save financial preferences"}</button>{message === null ? null : <p role="status">{message}</p>}</form>;
}
