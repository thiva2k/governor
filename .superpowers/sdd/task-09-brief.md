### Task 09 — Recurring occurrences, budgets, and overspending interventions

Base commit: `f2d1437`.

**Exact production files**
- `src/lib/domain/recurring.ts`
- `src/lib/app/recurring/recurring-service.ts`
- `src/lib/domain/budget.ts`
- `src/lib/app/budget/budget-service.ts`
- `src/lib/app/budget/budget-state-machine.ts`
- `src/lib/app/emergency/emergency-policy.ts`

**Exact RED tests**
- `tests/unit/app/recurring/recurring.test.ts`
- `tests/unit/app/budget/budget-state-machine.test.ts`
- `tests/unit/app/emergency/policy.test.ts`

**Recurring invariants**
- MoneyValue/decimal strings only; strict LocalDate validation and UUID/owner/version/state checks.
- Explicit occurrence lifecycle: `PLANNED -> GENERATED -> DUE -> OPEN -> PAID | PARTIAL | OVERDUE | SKIPPED | CANCELLED`, plus only necessary recovery paths `PARTIAL/OVERDUE -> PARTIAL | PAID | CANCELLED`; terminal states reject transitions. Every persisted transition is expected-state/version CAS with version+1.
- Amount paid is `0 <= paid <= due`; `PARTIAL` requires `0 < paid < due`, `PAID` requires paid==due, and residual is exact. Financial edits return declarative posting/reversal descriptors; never delete history.
- Monthly generation uses local calendar dates and clamps dueDay 29–31 to the real last day of shorter months, including leap years. Disabled expenses generate nothing. A one-off generates once and never rolls forward.
- At month end, an unresolved `GENERATED/DUE/OPEN/PARTIAL` occurrence becomes `OVERDUE`; enabled non-one-off expense generates exactly one next occurrence. Unique `(recurringExpenseId,dueDate)` and outbox idempotency make retries deterministic.
- Atomic plans must use schema-executable occurrence creates/CAS plus full AuditLog and OutboxEvent required fields; scope occurrence through `RecurringExpense.userId` relation.

**Budget invariants**
- Derive category spent only from cleared, non-voided/non-reversed expense postings in the active local-date BudgetPeriod. Pending/failed/cancelled postings and transfers do not count.
- Budget ceilings are presentation/control limits and MUST NOT be subtracted from safe-to-spend or emitted as financial encumbrances.
- Return exact spent, remaining (may be negative), overage, and percentage strings. Limit must be positive; malformed dates/enums/amounts fail closed.
- Detect threshold crossings at 70, 85, and 100 percent only when previous usage was below and current usage reaches/exceeds threshold. Emit a complete unique outbox descriptor per budget-period/threshold so retries do not duplicate notifications. No threshold mutation fields exist in Budget/BudgetPeriod; do not invent versions.
- When over 100%, return factual intervention data and the four conscious options: continue anyway, reduce another category, use next month's allowance, review spending. Never block a purchase or shame the user.
- Archived/cross-owner/cross-category budgets fail or exclude appropriately; BudgetPeriod membership/date bounds must be validated.

**Emergency invariants**
- Versioned states: `OFF -> WARN -> ON -> RESOLVED`. Below threshold (`availableBuffer < emergencyThreshold`) moves OFF/RESOLVED to WARN. Explicit activation moves WARN to ON. Recovery strictly above threshold moves WARN/ON to RESOLVED. Terminal/invalid/same-state events fail unless an explicit evaluation is a deterministic NOOP.
- `ON` exposes only Bills, Transport, Food, Emergency reserve recommendations; optional/discretionary recommendations are hidden. This policy never mutates budgets or transactions.
- Threshold is nonnegative, buffer may be negative, comparisons are exact. Return owner-scoped UserSettings CAS with version+1 plus full audit/outbox descriptors for changes. Retry/no-change is deterministic and produces no duplicate transition.

**TDD / gates**
- Write/commit all three RED suites before production; preserve real failing output.
- Cover transition matrices, terminal/stale/cross-owner cases, local-date/month-end/leap/one-off/idempotency, exact residuals; budget filters/signs/negative remaining/threshold crossings/retries/no safe-to-spend encumbrance; emergency equality/negative buffer/activation/recovery/recommendation isolation.
- Focused: `rtk pnpm test:unit tests/unit/app/recurring/recurring.test.ts tests/unit/app/budget/budget-state-machine.test.ts tests/unit/app/emergency/policy.test.ts`.
- Broader: full unit, typecheck, lint, Prisma validate, production webpack build.
- Write/force-add `.superpowers/sdd/task-09-report.md`; separate RED, GREEN, report commits. Exact author+committer `thiva2k <178917250+thiva2k@users.noreply.github.com>`. No schema/UI changes, no push.
