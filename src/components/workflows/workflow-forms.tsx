"use client";

import { useState } from "react";

type FormAction = (formData: FormData) => void | Promise<void>;
type CategoryOption = { readonly id: string; readonly name: string };

function useIdempotencyKey(prefix: string): string {
  const [key] = useState(() => `${prefix}:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`);
  return key;
}

function IdempotencyKey({ value }: { readonly value: string }) {
  return <label className="sr-only">Idempotency key<input name="idempotencyKey" value={value} readOnly /></label>;
}

export function BudgetLimitForm({ action, budgetId, currentLimit }: { readonly action: FormAction; readonly budgetId: string; readonly currentLimit: string }) {
  const key = useIdempotencyKey("budget-limit");
  return <form action={action} className="compact-form"><input name="budgetId" type="hidden" value={budgetId} /><IdempotencyKey value={key} /><label>Monthly limit<input aria-label="Monthly limit" name="limitAmount" inputMode="decimal" defaultValue={currentLimit} required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><button type="submit">Save budget limit</button></form>;
}

export function ImpulseCooldownForm({ action, categories }: { readonly action: FormAction; readonly categories: readonly CategoryOption[] }) {
  const key = useIdempotencyKey("impulse-create");
  return <form action={action} className="compact-form"><IdempotencyKey value={key} /><label>Item<input name="item" required maxLength={200} /></label><label>Price<input name="amount" inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><label>Reason<textarea name="reason" required maxLength={1000} /></label><label>Classification<select name="categoryId" required defaultValue=""><option value="" disabled>Select a category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><label>For optional cooldowns<select name="cooldownChoice" defaultValue="WAIT"><option value="WAIT">Start the cooldown</option><option value="DECIDE_NOW">Decide now</option></select></label><button type="submit">Start cooldown</button></form>;
}

export function ImpulseDecisionForm({ action, impulseId, version }: { readonly action: FormAction; readonly impulseId: string; readonly version: number }) {
  const key = useIdempotencyKey("impulse-decision");
  return <form action={action} className="inline-form"><input name="impulseId" type="hidden" value={impulseId} /><input name="expectedState" type="hidden" value="DECISION" /><input name="expectedVersion" type="hidden" value={version} /><IdempotencyKey value={key} /><button name="action" value="buy" type="submit">Record buy decision</button><button name="action" value="skip" type="submit">Record skip decision</button><button name="action" value="extend_wait" type="submit">Extend cooldown</button></form>;
}

export function MilestoneReviewForm({ action, goalId, milestoneId, goalVersion, milestoneVersion }: { readonly action: FormAction; readonly goalId: string; readonly milestoneId: string; readonly goalVersion: number; readonly milestoneVersion: number }) {
  const key = useIdempotencyKey("milestone-review");
  return <form action={action} className="inline-form"><input name="goalId" type="hidden" value={goalId} /><input name="milestoneId" type="hidden" value={milestoneId} /><input name="expectedGoalVersion" type="hidden" value={goalVersion} /><input name="expectedMilestoneVersion" type="hidden" value={milestoneVersion} /><IdempotencyKey value={key} /><button type="submit">Confirm eligible milestone</button></form>;
}

export function PaydayProposalForm({ action }: { readonly action: FormAction }) {
  const key = useIdempotencyKey("payday-proposal");
  return <form action={action} className="compact-form"><IdempotencyKey value={key} /><label>Salary received<input name="incomeAmount" inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><label>Payday date<input name="paydayDate" type="date" required /></label><label>Period end<input name="endDate" type="date" required /></label><button type="submit">Propose salary plan</button><p className="quiet-copy">This records a proposal only. It never initiates a bank payment or transfer.</p></form>;
}

export function PaydayConfirmationForm({ action, cycleId, version }: { readonly action: FormAction; readonly cycleId: string; readonly version: number }) {
  const key = useIdempotencyKey("payday-confirm");
  return <form action={action} className="compact-form"><input name="cycleId" type="hidden" value={cycleId} /><input name="expectedVersion" type="hidden" value={version} /><IdempotencyKey value={key} /><label>Allocation name<input name="allocationName" required maxLength={120} /></label><label>Allocation amount<input name="allocationAmount" inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><input name="isReserved" type="hidden" value="false" /><label><input name="isReserved" type="checkbox" value="true" /> Reserve this allocation</label><button type="submit">Confirm allocation proposal</button><p className="quiet-copy">Confirmation reserves this plan in Governor; it never creates a bank payment or transfer.</p></form>;
}

export function RecurringExpenseForm({ action, categories, expense }: { readonly action: FormAction; readonly categories: readonly CategoryOption[]; readonly expense?: { readonly id: string; readonly categoryId: string | null; readonly name: string; readonly amount: string; readonly priority: "ESSENTIAL" | "IMPORTANT" | "OPTIONAL"; readonly dueDay: number; readonly isEnabled: boolean; readonly isOneOff: boolean } }) {
  const key = useIdempotencyKey("recurring-expense");
  return <form action={action} className="compact-form"><input name="recurringExpenseId" type="hidden" value={expense?.id ?? ""} /><IdempotencyKey value={key} /><label>Obligation<input name="name" defaultValue={expense?.name} required maxLength={160} /></label><label>Amount<input name="amount" defaultValue={expense?.amount} inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><label>Priority<select name="priority" defaultValue={expense?.priority ?? "IMPORTANT"}><option value="ESSENTIAL">Essential</option><option value="IMPORTANT">Important</option><option value="OPTIONAL">Optional</option></select></label><label>Due day<input name="dueDay" type="number" min="1" max="31" defaultValue={expense?.dueDay ?? 1} required /></label><label>First due date<input name="dueDate" type="date" required /></label><label>Category<select name="categoryId" defaultValue={expense?.categoryId ?? ""}><option value="">No category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><input name="isEnabled" type="hidden" value="false" /><label><input name="isEnabled" type="checkbox" value="true" defaultChecked={expense?.isEnabled ?? true} /> Enabled</label><input name="isOneOff" type="hidden" value="false" /><label><input name="isOneOff" type="checkbox" value="true" defaultChecked={expense?.isOneOff ?? false} /> One-off</label><button type="submit">Save obligation</button></form>;
}

export function RecurringOccurrenceForm({ action, occurrenceId, version, state }: { readonly action: FormAction; readonly occurrenceId: string; readonly version: number; readonly state: string }) {
  const key = useIdempotencyKey("recurring-occurrence");
  return <form action={action} className="inline-form"><input name="occurrenceId" type="hidden" value={occurrenceId} /><input name="expectedVersion" type="hidden" value={version} /><IdempotencyKey value={key} /><label>Occurrence action<select name="event" defaultValue={state === "OPEN" || state === "PARTIAL" || state === "OVERDUE" ? "record_paid" : state === "PLANNED" ? "generate" : state === "GENERATED" ? "mark_due" : "open"}><option value="generate">Generate occurrence</option><option value="mark_due">Mark due</option><option value="open">Open for settlement</option><option value="record_paid">Record paid</option><option value="record_partial">Record partial payment</option><option value="skip">Skip occurrence</option><option value="cancel">Cancel occurrence</option></select></label><label>Payment amount when recording payment<input name="paymentAmount" inputMode="decimal" pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><button type="submit">Save occurrence</button></form>;
}

export function DailyCheckinForm({ action }: { readonly action: FormAction }) {
  const key = useIdempotencyKey("daily-checkin");
  const [answer, setAnswer] = useState<"YES" | "NO" | "">("");
  return <form action={action} className="compact-form"><IdempotencyKey value={key} /><fieldset><legend>Did you follow today&apos;s plan?</legend><label><input name="followedPlan" type="radio" value="YES" required checked={answer === "YES"} onChange={() => setAnswer("YES")} /> Yes</label><label><input name="followedPlan" type="radio" value="NO" required checked={answer === "NO"} onChange={() => setAnswer("NO")} /> No</label></fieldset><label>Reason if no<select name="reason" disabled={answer !== "NO"} required={answer === "NO"} defaultValue=""><option value="" disabled>Select a factual reason</option><option value="UNEXPECTED_EXPENSE">Unexpected expense</option><option value="IMPULSE_PURCHASE">Impulse purchase</option><option value="TRANSPORT">Transport</option><option value="FOOD">Food</option><option value="EMERGENCY">Emergency</option><option value="OTHER">Other</option></select></label><label>Optional note<textarea name="notes" maxLength={1000} /></label><button type="submit">Save check-in</button></form>;
}
