"use client";

import { useState } from "react";

import { impulseIntentLabel, type ImpulseIntent } from "../../lib/domain/impulse";

type FormAction = (formData: FormData) => void | Promise<void>;
type CategoryOption = { readonly id: string; readonly name: string };

const workflowErrorMessages = {
  UNAUTHENTICATED: "Your session is no longer available. Sign in again to retry.",
  FORBIDDEN: "This record is unavailable for your account.",
  VERSION_MISMATCH: "This record changed before your update. Refresh and review the latest values.",
  INVALID_INPUT: "Check the form values and try again.",
  UNKNOWN_ERROR: "We could not confirm this change. Keep this request key and try again.",
} as const;

type WorkflowErrorCode = keyof typeof workflowErrorMessages;
type WorkflowFailure = { readonly code: WorkflowErrorCode; readonly message: string };

function workflowFailure(error: unknown): WorkflowFailure {
  const candidate = typeof error === "object" && error !== null ? error as { readonly code?: unknown } : null;
  const code = typeof candidate?.code === "string" && Object.prototype.hasOwnProperty.call(workflowErrorMessages, candidate.code)
    ? candidate.code as WorkflowErrorCode
    : "UNKNOWN_ERROR";
  return { code, message: workflowErrorMessages[code] };
}

function newIdempotencyKey(prefix: string): string {
  return `${prefix}:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function useWorkflowSubmission(prefix: string, action: FormAction): { readonly key: string; readonly failure: WorkflowFailure | null; readonly submit: FormAction } {
  const [key, setKey] = useState(() => newIdempotencyKey(prefix));
  const [failure, setFailure] = useState<WorkflowFailure | null>(null);
  return {
    key,
    failure,
    async submit(formData: FormData): Promise<void> {
      setFailure(null);
      try {
        await action(formData);
        setKey(newIdempotencyKey(prefix));
      } catch (error) {
        // Keep the request key intact: the caller cannot know whether the write reached the server.
        setFailure(workflowFailure(error));
      }
    },
  };
}

function WorkflowSubmissionStatus({ failure }: { readonly failure: WorkflowFailure | null }) {
  if (failure === null) return null;
  return <p role="alert">{failure.message} (Error code: {failure.code})</p>;
}

function IdempotencyKey({ value }: { readonly value: string }) {
  return <label className="sr-only">Idempotency key<input name="idempotencyKey" value={value} readOnly /></label>;
}

export function BudgetLimitForm({ action, budgetId, currentLimit, version }: { readonly action: FormAction; readonly budgetId: string; readonly currentLimit: string; readonly version: number }) {
  const { key, failure, submit } = useWorkflowSubmission("budget-limit", action);
  return <form action={submit} className="compact-form"><input name="budgetId" type="hidden" value={budgetId} /><input name="expectedVersion" type="hidden" value={version} /><IdempotencyKey value={key} /><label>Monthly limit<input aria-label="Monthly limit" name="limitAmount" inputMode="decimal" defaultValue={currentLimit} required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><WorkflowSubmissionStatus failure={failure} /><button type="submit">Save budget limit</button></form>;
}

export function ImpulseCooldownForm({ action, categories }: { readonly action: FormAction; readonly categories: readonly CategoryOption[] }) {
  const { key, failure, submit } = useWorkflowSubmission("impulse-create", action);
  return <form action={submit} className="compact-form"><IdempotencyKey value={key} /><label>Item<input name="item" required maxLength={200} /></label><label>Price<input name="amount" inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><label>Reason<textarea name="reason" required maxLength={1000} /></label><fieldset><legend>Need or want?</legend><label><input name="intent" type="radio" value="NEED" required />Need</label><label><input name="intent" type="radio" value="WANT" />Want</label><label><input name="intent" type="radio" value="NOT_SURE" />Not sure</label></fieldset><label>Classification<select name="categoryId" required defaultValue=""><option value="" disabled>Select a category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><label>For optional cooldowns<select name="cooldownChoice" defaultValue="WAIT"><option value="WAIT">Start the cooldown</option><option value="DECIDE_NOW">Decide now</option></select></label><WorkflowSubmissionStatus failure={failure} /><button type="submit">Start cooldown</button></form>;
}

export function ImpulseDecisionForm({ action, impulseId, intent = "NOT_SURE", canExtendWait, version }: { readonly action: FormAction; readonly impulseId: string; readonly intent?: ImpulseIntent; readonly canExtendWait: boolean; readonly version: number }) {
  const { key, failure, submit } = useWorkflowSubmission("impulse-decision", action);
  return <form action={submit} className="inline-form"><input name="impulseId" type="hidden" value={impulseId} /><input name="expectedState" type="hidden" value="DECISION" /><input name="expectedVersion" type="hidden" value={version} /><IdempotencyKey value={key} /><p>Intent: <span>{impulseIntentLabel(intent)}</span></p><p>Do you still want this?</p><WorkflowSubmissionStatus failure={failure} /><button name="action" value="buy" type="submit">BUY</button><button name="action" value="skip" type="submit">SKIP</button>{canExtendWait ? <button name="action" value="extend_wait" type="submit">EXTEND WAIT</button> : <p className="quiet-copy">No further extension is available for this cooldown.</p>}</form>;
}

export function MilestoneReviewForm({ action, goalId, milestoneId, goalVersion, milestoneVersion }: { readonly action: FormAction; readonly goalId: string; readonly milestoneId: string; readonly goalVersion: number; readonly milestoneVersion: number }) {
  const { key, failure, submit } = useWorkflowSubmission("milestone-review", action);
  return <form action={submit} className="inline-form"><input name="goalId" type="hidden" value={goalId} /><input name="milestoneId" type="hidden" value={milestoneId} /><input name="expectedGoalVersion" type="hidden" value={goalVersion} /><input name="expectedMilestoneVersion" type="hidden" value={milestoneVersion} /><IdempotencyKey value={key} /><WorkflowSubmissionStatus failure={failure} /><button type="submit">Confirm eligible milestone</button></form>;
}

export function PaydayProposalForm({ action }: { readonly action: FormAction }) {
  const { key, failure, submit } = useWorkflowSubmission("payday-proposal", action);
  return <form action={submit} className="compact-form"><IdempotencyKey value={key} /><label>Salary received<input name="incomeAmount" inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><label>Payday date<input name="paydayDate" type="date" required /></label><label>Period end<input name="endDate" type="date" required /></label><WorkflowSubmissionStatus failure={failure} /><button type="submit">Propose salary plan</button><p className="quiet-copy">This records a proposal only. It never initiates a bank payment or transfer.</p></form>;
}

export function PaydayAllocationEditorForm({ action, cycleId, version, allocations }: { readonly action: FormAction; readonly cycleId: string; readonly version: number; readonly allocations: readonly { readonly name: string; readonly amount: string; readonly isReserved: boolean }[] }) {
  const { key, failure, submit } = useWorkflowSubmission("payday-edit", action);
  const [rows, setRows] = useState(() => allocations.length === 0 ? [{ name: "", amount: "", isReserved: false }] : allocations.map((allocation) => ({ ...allocation })));
  return <form action={submit} className="compact-form"><input name="cycleId" type="hidden" value={cycleId} /><input name="expectedVersion" type="hidden" value={version} /><input name="allocationCount" type="hidden" value={rows.length} /><IdempotencyKey value={key} />{rows.map((row, index) => <fieldset key={index}><legend>Allocation {index + 1}</legend><label>Allocation name {index + 1}<input name={`allocationName:${index}`} defaultValue={row.name} required maxLength={120} /></label><label>Allocation amount {index + 1}<input name={`allocationAmount:${index}`} defaultValue={row.amount} inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><input name={`allocationReserved:${index}`} type="hidden" value="false" /><label><input name={`allocationReserved:${index}`} type="checkbox" value="true" defaultChecked={row.isReserved} /> Reserve this allocation</label>{rows.length > 1 ? <button type="button" onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))}>Remove allocation {index + 1}</button> : null}</fieldset>)}<button type="button" onClick={() => setRows((current) => [...current, { name: "", amount: "", isReserved: false }])}>Add allocation</button><WorkflowSubmissionStatus failure={failure} /><button type="submit">Save allocation draft</button><p className="quiet-copy">This saves an editable Governor proposal only. It never initiates a bank payment or transfer.</p></form>;
}

export function PaydayConfirmationForm({ action, cycleId, version }: { readonly action: FormAction; readonly cycleId: string; readonly version: number }) {
  const { key, failure, submit } = useWorkflowSubmission("payday-confirm", action);
  return <form action={submit} className="compact-form"><input name="cycleId" type="hidden" value={cycleId} /><input name="expectedVersion" type="hidden" value={version} /><IdempotencyKey value={key} /><WorkflowSubmissionStatus failure={failure} /><button type="submit">Confirm allocation proposal</button><p className="quiet-copy">Confirmation reserves this plan in Governor; it never creates a bank payment or transfer.</p></form>;
}

export function PaydayAdvanceForm({ action, cycleId, version, event }: { readonly action: FormAction; readonly cycleId: string; readonly version: number; readonly event: "allocation_posted" | "allocation_effective" }) {
  const { key, failure, submit } = useWorkflowSubmission(`payday-${event}`, action);
  const label = event === "allocation_posted" ? "Record allocation posted" : "Mark allocation effective";
  return <form action={submit} className="inline-form"><input name="cycleId" type="hidden" value={cycleId} /><input name="expectedVersion" type="hidden" value={version} /><input name="event" type="hidden" value={event} /><IdempotencyKey value={key} /><WorkflowSubmissionStatus failure={failure} /><button type="submit">{label}</button><p className="quiet-copy">This records a Governor workflow transition only; it never initiates a bank payment or transfer.</p></form>;
}

export function RecurringExpenseForm({ action, categories, expense }: { readonly action: FormAction; readonly categories: readonly CategoryOption[]; readonly expense?: { readonly id: string; readonly categoryId: string | null; readonly name: string; readonly amount: string; readonly priority: "ESSENTIAL" | "IMPORTANT" | "OPTIONAL"; readonly dueDay: number; readonly isEnabled: boolean; readonly isOneOff: boolean } }) {
  const { key, failure, submit } = useWorkflowSubmission("recurring-expense", action);
  return <form action={submit} className="compact-form"><input name="recurringExpenseId" type="hidden" value={expense?.id ?? ""} /><IdempotencyKey value={key} /><label>Obligation<input name="name" defaultValue={expense?.name} required maxLength={160} /></label><label>Amount<input name="amount" defaultValue={expense?.amount} inputMode="decimal" required pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><label>Priority<select name="priority" defaultValue={expense?.priority ?? "IMPORTANT"}><option value="ESSENTIAL">Essential</option><option value="IMPORTANT">Important</option><option value="OPTIONAL">Optional</option></select></label><label>Due day<input name="dueDay" type="number" min="1" max="31" defaultValue={expense?.dueDay ?? 1} required /></label><label>First due date<input name="dueDate" type="date" required /></label><label>Category<select name="categoryId" defaultValue={expense?.categoryId ?? ""}><option value="">No category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><input name="isEnabled" type="hidden" value="false" /><label><input name="isEnabled" type="checkbox" value="true" defaultChecked={expense?.isEnabled ?? true} /> Enabled</label><input name="isOneOff" type="hidden" value="false" /><label><input name="isOneOff" type="checkbox" value="true" defaultChecked={expense?.isOneOff ?? false} /> One-off</label><WorkflowSubmissionStatus failure={failure} /><button type="submit">Save obligation</button></form>;
}

export function RecurringOccurrenceForm({ action, occurrenceId, version, state }: { readonly action: FormAction; readonly occurrenceId: string; readonly version: number; readonly state: string }) {
  const { key, failure, submit } = useWorkflowSubmission("recurring-occurrence", action);
  return <form action={submit} className="inline-form"><input name="occurrenceId" type="hidden" value={occurrenceId} /><input name="expectedVersion" type="hidden" value={version} /><IdempotencyKey value={key} /><label>Occurrence action<select name="event" defaultValue={state === "OPEN" || state === "PARTIAL" || state === "OVERDUE" ? "record_paid" : state === "PLANNED" ? "generate" : state === "GENERATED" ? "mark_due" : "open"}><option value="generate">Generate occurrence</option><option value="mark_due">Mark due</option><option value="open">Open for settlement</option><option value="record_paid">Record paid</option><option value="record_partial">Record partial payment</option><option value="skip">Skip occurrence</option><option value="cancel">Cancel occurrence</option></select></label><label>Payment amount when recording payment<input name="paymentAmount" inputMode="decimal" pattern="(?:0|[1-9][0-9]*)\\.[0-9]{2}" /></label><WorkflowSubmissionStatus failure={failure} /><button type="submit">Save occurrence</button></form>;
}

export function DailyCheckinForm({ action }: { readonly action: FormAction }) {
  const { key, failure, submit } = useWorkflowSubmission("daily-checkin", action);
  const [answer, setAnswer] = useState<"YES" | "NO" | "">("");
  return <form action={submit} className="compact-form"><IdempotencyKey value={key} /><fieldset><legend>Did you follow today&apos;s plan?</legend><label><input name="followedPlan" type="radio" value="YES" required checked={answer === "YES"} onChange={() => setAnswer("YES")} /> Yes</label><label><input name="followedPlan" type="radio" value="NO" required checked={answer === "NO"} onChange={() => setAnswer("NO")} /> No</label></fieldset><label>Reason if no<select name="reason" disabled={answer !== "NO"} required={answer === "NO"} defaultValue=""><option value="" disabled>Select a factual reason</option><option value="UNEXPECTED_EXPENSE">Unexpected expense</option><option value="IMPULSE_PURCHASE">Impulse purchase</option><option value="TRANSPORT">Transport</option><option value="FOOD">Food</option><option value="EMERGENCY">Emergency</option><option value="OTHER">Other</option></select></label><label>Optional note<textarea name="notes" maxLength={1000} /></label><WorkflowSubmissionStatus failure={failure} /><button type="submit">Save check-in</button></form>;
}
