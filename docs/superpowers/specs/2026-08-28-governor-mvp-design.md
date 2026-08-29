# Governor MVP Design Specification

**Version:** 2026-08-28 (Planning-Ready Draft)  
**Status:** Design approved; reconciled with independent review corrections  
**Scope:** MVP for single-user private financial-discipline PWA  

## Global constraints (verbatim-aligned requirements)

- Private, mobile-first, single-user financial-discipline PWA.
- KPI is **monthly money retained**.
- No shame, no user-facing account passwords/PIN storage, no silent financial writes.
- MVP uses:
  - Next.js App Router, React, strict TypeScript
  - Tailwind CSS + shadcn/ui
  - PostgreSQL (Vercel managed) + Prisma ORM
  - Auth.js GitHub OAuth, immutable GitHub numeric identity only for `thiva2k`
  - QStash delayed delivery + Vercel Cron
  - Vercel deploy target
- Deployment assumptions:
  - Vercel Hobby-compatible MVP
  - QStash for precise and delayed impulse delivery
  - Vercel Cron only as a reconciliation/safety-net routine and never as timing source of correctness
  - Notification correctness uses dueAt/state/version/idempotency keys, not trigger timestamps
- Default locale/currency/timezone: LKR, Asia/Colombo.
- No public registration; no bank payment initiation in MVP.
- Only explicit user authorization for any future payment action.
- Protected savings account is visually and behaviorally separate; can be hidden from spending dashboard.
- All gates must pass before merge.

## 1) Product contract and acceptance shape

Governor solves pre-spend friction, not post-factum guilt.  
Core interaction surfaces:
- Dashboard (safe-to-spend, savings progress, warnings, upcoming obligations)
- Transactions (manual expense/income/transfer/savings entry + history + edits with audit)
- Budgets (category ceilings + progress)
- Impulse Control
- Savings Goals
- Payday
- Recurring Expenses
- Weekly Review
- Accounts + Settings
- Bottom nav: Home / Transactions / Add / Goals / More
- Add sheet: Expense, Income, Impulse Purchase, Transfer

Seed defaults are editable by settings; they must never be hard-coded into financial math:
- Income: `80,000` LKR
- Spending account name: Commercial Bank spending account
- Savings account name: HNB protected savings/Exit Fund
- Categories/limits and defaults:
  - Transport `18,000`
  - Food Delivery `10,000`
  - Internet `2,500`
  - Phone `2,500`
  - ChatGPT `7,000`
  - Uber One `599`
  - Food/aunt `10,000`
  - Savings target `20,000`
  - Koko final `2,700` then disabled
  - Aunt obligation owed `5,000`
- Milestones: `100,000`, `250,000`, `500,000` with manual confirmation to unlock next.
- Cooldowns:
  - `<2,000`: `30m`
  - `2,000-5,000`: `2h`
  - `5,000-15,000`: `24h`
  - `>15,000`: `72h`
  - Thresholds editable
- Seed transactional samples must preserve behavior that makes **Uber Eats** a clear discretionary pressure:
  - Uber `16,811.02`
  - Uber Eats `29,248.10`
  - Internet `2,097-2,796`
  - Phone up to `2,500`
  - Uber One `599`
  - Koko `2,700` final

## 2) Architecture

### 2.1 Runtime layers

1. **Presentation layer** (`/app`, `/components`)  
   Mobile-first, high information density UI with low clutter and factual copy only.
2. **Application services** (`/lib/app`)  
   Use-case orchestration (budget, impulse, payday, notifications, import, review).
3. **Domain layer** (`/lib/domain`)  
   Pure deterministic logic: money, ledger, safe-to-spend engine, state transition guards.
4. **DAL/Policy layer** (`/lib/dal`)  
   Ownership checks, ownership-aware queries, audit event creation, and transaction wrappers.
5. **Persistence** (`/prisma`, PostgreSQL)  
   Canonical tables + outbox/inbox + immutable event audit records.
6. **Infrastructure jobs** (`/lib/jobs`, API routes, cron handlers, webhook/scheduled handlers)  
   QStash consumers, cron dispatch, provider sync checks.

Auth and route boundaries follow Next.js App Router conventions via `auth.ts`, `src/app/api/auth/[...nextauth]/route.ts`, and `proxy.ts`, and every Server Action/route handler performs ownership checks.

### 2.2 Primary data flow

#### A. Transaction / posting flow
- UI submits command payload + idempotency key + optimistic version.
- App service validates, maps into `TransactionHeader` + `TransactionPosting` commands.
- DAL enforces user ownership + writes in a single DB transaction.
- Posting ledger updates derived `safe-to-spend` caches asynchronously via deterministic recompute command.
- Changes emitted to `AuditLog`; events persisted in `OutboxEvent` for integrations and notifications.

#### B. Payday flow
- Salary event creates an open payroll cycle.
- User proposes allocations in UI.
- Confirmed allocation becomes `payday_cycle` entries with state.
- Reserved allocations reflected as encumbrances until cleared postings materialize.

#### C. Impulse flow
- Impulse command creates pending cooldown deadline.
- QStash schedules completion event.
- On completion, user decision states (BUY/SKIP/EXTEND_WAIT) update analytics and encumbrances.

#### D. Notification flow
- Domain emits notification intent with expected state/version.
- Notification service writes an `OutboxEvent`.
- Dispatcher marks idempotent transitions (`SCHEDULED -> ENQUEUED -> DELIVERED/STALE/FAILED`).
- Stale deliveries are rejected by expected state/version and key mismatch.

## 3) Time semantics and identity model

Correction #2 explicitly requires strict separation:

1. **`Instant` (UTC timestamp in DB + APIs)**  
   - Used for events: user actions, job schedule receipts, payment authorization attempts, dedupe windows.
2. **`LocalDate` (date-only in DB)**  
   - Used for transaction effective dates, budget periods, payday dates, recurring occurrences.
3. **`Local wall-time + IANA zone` (routine schedule)**  
   - Used for "daily/weekly" routines and human-facing deadlines in Asia/Colombo.

Rule:
- All database persistence stores both `Instant` and normalized `LocalDate` where required.
- Every scheduled/cron decision is computed from an `effective_local_date` + timezone offset mapping.
- All idempotency keys for daily/weekly routines and routine dispatch include `Asia/Colombo` local date (for example `routine:payday-check:2026-08-28`).

## 4) Domain model and invariants

### 4.1 Core domain tables

Tables required:
- `User`, `UserSettings`, `Account`, `Category`, `Transaction`, `TransactionPosting`, `Budget`, `BudgetPeriod`, `RecurringExpense`, `RecurringOccurrence`, `ImpulsePurchase`, `SavingsGoal`, `Notification`, `NotificationDelivery`, `OutboxEvent`, `BankConnection`, `MerchantRule`, `ImportBatch`, `ImportRow`, `PaydayCycle`, `PaydayAllocation`, `FinancialCheckin`, `WeeklyReview`, `AuditLog`, `PushSubscription`.

### 4.2 Required Account fields and usage
`Account` includes all required fields:
- `id`, `name`, `bank`, `account_type`, `current_balance`, `currency`, `is_spending_account`, `is_savings_account`, `sync_provider`, `sync_status`, `created_at`, `updated_at`

Constraints:
- Exactly one spending account per user may be active (configurable by setting).
- Optional at most one savings account flagged as protected by user setting.
- Protected savings is excluded from safe-to-spend unless explicitly included for reserved checks only.

### 4.3 Required transaction fields
`TransactionPosting` carries:
- `amount`, `merchant`, `category`, `account`, `date`, `notes`, `recurring`, `source`, `confidence`, `manually_reviewed`

Plus:
- `source` enumerates: `manual`, `system`, `qstash`, `import`, `payday`, `scheduler`
- `recurring` includes occurrence link to `RecurringOccurrence`.

### 4.4 Money value and arithmetic

- All persisted monetary values are `DECIMAL(14,2)`.
- Domain-only `Money` value object using decimal arithmetic (not float).
- Serialization across API boundaries as strings (e.g., `"1234.50"`).
- Percentages:
 - `ratio = numerator / denominator`.
 - If denominator is zero, percentage result is `0.00` and event records include `invalid_denominator`.
- Rounding policy:
  - `HALF_AWAY_FROM_ZERO` to 2 decimals for all user-visible values.
  - Internal ledgers keep 4-decimal precision for staging only when derived calculations require (then round when stored).

### 4.5 Audit and immutable history
- `Transaction`, `TransactionPosting`, `AuditLog`, and `NotificationDelivery` are append-only by default.
- Edits to financial records create compensating entries rather than destructive updates:
  - `reversed` or `amended` flags
  - replacement pointers
  - `manual_reviewed_by` + timestamp metadata
- No destructive delete of financial records; soft-delete policy for records with business history.

## 5) Safe-to-spend invariants (critical)

This section reconciles corrections #1, #7, #8.

### 5.1 Source-of-truth rule
Financial truth is:
1) append-only transaction headers + postings  
2) balanced postings for assets/liabilities changes.

Transfers do **not** count as income or expense for any KPI and cannot inflate safe-to-spend or avoided metrics.

### 5.2 Cleared balance definition
For any payday period:
- `cleared_spending_balance` is derived only from `TransactionPosting` rows where:
  - account is spending account
  - posting status = `CLEARED`
  - state of transaction is not reversed/voided.
- Pending postings are excluded from this balance and shown separately.
- `safe_to_spend_display = cleared_spending_balance - open_encumbrances`.
- No clamping; result can be negative.
- Do **not** subtract discretionary ceilings in this formula.

### 5.3 Open encumbrances (exactly once)
Each component subtracted once:
1. Unpaid essential/important recurring occurrences due before next salary (remaining principal of outstanding).
2. Confirmed reserved payday allocations not yet represented by cleared spending postings.
3. Protected operating buffer configured in `UserSettings` (`safety_buffer`).

### 5.4 Reservation lifecycle and accounting states

#### Reservation
- `proposed` -> `authorized` -> `reserved` -> `consumed` / `cancelled` / `partially_consumed`.
- `partially_consumed`: create residual reservation state with remaining amount.
- `reversed`: linked compensating reservation reversal row + analytics decrement.

#### Partial payment
- A partially paid recurring occurrence or payroll reservation creates residual `amount_due` state.
- Residual is included in open encumbrances.

#### Reversal
- Reversal writes inverse posting with matching `parent_posting_id`, marks parent `reversed=true`.
- Safe-to-spend recompute consumes inverse posting with sign semantics.

#### Refund
- For expense purchase reversals/refunds, create:
  - explicit negative expense posting
  - optional `impulse_reversal` marker when refund originated from impulse decision.

### 5.5 Pending semantics
- `POSTING_PENDING`: excluded from computed safe-to-spend and budget usage.
- Pending rows remain visible in dashboard pending block only.
- If a pending row transitions to posted/failed/cancelled, only then should safe-to-spend recalc.

### 5.6 Serialization + bounds
- Money object returns string with exactly two decimals.
- Avoid integer overflow by strict DB decimal range validation.
- Prevent accidental subtraction with undefined/null by explicit zero defaults in domain functions.

### 5.7 Property/invariant tests (non-code summary)
- `safeToSpend_no_overlap`: identical open encumbrance added once regardless of path.
- `safeToSpend_pending_excluded`.
- `ledger_double_entry_balanced`: postings debits/credits net to zero per financial header.
- `no_double_count_partial`: partial reservation state still counts remaining amount only.
- `idempotent_recompute`: same ledger state yields same safe-to-spend repeatedly.
- `reversal_roundtrip`: posting + reversal restores pre-state.
- `zero_denominator_percent`: returns 0 and logs validation.

## 6) State machines (corrective requirement #9)

All state transitions are explicit, deterministic, and persisted with version columns.

### 6.1 Payday workflow
States: `OPEN` -> `PROPOSED` -> `CONFIRMED` -> `ALLOCATED` -> `ACTIVE` -> `CLOSED`.

Transitions:
- `OPEN` + `salary_received` -> `PROPOSED`
- `PROPOSED` + `allocation_edit` -> `PROPOSED` (version++ with event)
- `PROPOSED` + `allocate_confirm` -> `CONFIRMED`
- `CONFIRMED` + `allocation_posted` -> `ALLOCATED`
- `ALLOCATED` + `allocation_effective` -> `ACTIVE`
- `ACTIVE` + `period_end` -> `CLOSED`
- Any state + `cancellation` -> `CLOSED` where allowed.

Guard:
- `sum(allocations) <= income` must hold.
- Transfers remain out-of-scope for execution here (no payment initiation in MVP).

### 6.2 Emergency mode
States: `OFF` -> `WARN` -> `ON` -> `RESOLVED`.

Trigger to `WARN` when available buffer < configured emergency threshold.
While `ON`, recommendations surface only Bills, Transport, Food, and Emergency reserve options.
Transition to `RESOLVED` when safe-to-spend recovers above configured threshold.

### 6.3 Recurring expense occurrence
States: `PLANNED` -> `GENERATED` -> `DUE` -> `OPEN` -> `PAID` / `PARTIAL` / `OVERDUE` / `SKIPPED` / `CANCELLED`.

Priority field: Essential / Important / Optional.
Month-end roll-forward rule:
- `GENERATED` occurrence with no action by month-end becomes `OVERDUE` and new occurrence generated for next cycle (except one-off).

### 6.4 Impulse cooldown
States: `CREATED` -> `PENDING` -> `EXTENDED` -> `DECISION` -> `BOUGHT`/`SKIPPED`/`EXPIRED`.
- `EXTENDED` can repeat with bounded count/rule.
- `DECISION` requires explicit action or timeout path to `SKIPPED` as stale.
- QStash replay uses expected state/version for stale-check rejection.

### 6.5 Milestone lifecycle
For each savings milestone:
- `LOCKED` -> `ELIGIBLE` -> `REACHED_PENDING_REVIEW` -> `UNLOCKED`.
- Unlock requires manual confirmation and stores reviewer timestamp.

### 6.6 Notifications
States: `UNSCHEDULED` -> `SCHEDULED` -> `ENQUEUED` -> `SENT` / `STALE` / `FAILED` / `CANCELLED`.

Rules:
- One routine notification max per local day per user unless critical threshold crossing.
- Compare-and-set updates enforce stale prevention with outbox version.

## 7) Merchant rule engine (correction #13)

### 7.1 Deterministic ordering
For each classification run:
1. exact user rules (priority asc, then created_at asc)
2. contains rules
3. regex rules (RE2-safe subset, length-limited)
4. default fallback mapping

Normalization:
- lowercase
- trim punctuation/extra spaces
- strip diacritics
- collapse consecutive spaces.

Safe regex limits:
- max pattern length 200
- compile-time validation with RE2 (or safe equivalent) to avoid catastrophic backtracking.
- forbidden constructs (catastrophic quantifiers) blocked by parser policy.

Prospective semantics:
- rules apply prospectively on read/entry unless explicit reclassification event exists on that transaction.
- explicit reclassification stores user override and precedence rank.

Defaults:
- Uber -> Transport
- Uber Eats -> Food Delivery
- Uber One / Apple / iCloud / OpenAI / ChatGPT / Truecaller -> Subscriptions

## 8) Transaction import lifecycle and conflict model (correction #8)

1) Upload CSV as `ImportBatch`.
2) User maps source headers.
3) Parse with locale-aware date/currency parser (`en-LK` default; user-selectable separator/decimals).
4) Validation pass:
   - required fields
   - account existence
   - type/category validity
   - duplicates by batch fingerprint
   - posting balance check
5) Preview screen:
   - per-row status: valid/invalid/duplicate/conflict
   - confidence score
6) Batch commit with optimistic transaction and `idempotency_key`.
7) Conflict review:
   - provider/fingerprint collision with existing posting
   - user-selectable action: skip/replace/keep existing/merge metadata
8) Manual override:
   - if user edited value for row, row status remains user-locked and not overwritten by re-parse.

Deduplication:
- primary key by provider transaction id where present.
- fallback hash: `account + date + amount + merchant + description` normalized.
- dedupe and conflict review stored in `ImportRow`.

Pending reconciliation:
- if imported row maps to pending bank row then mark `PENDING_RECONCILIATION`.
- later match to cleared updates row status and writes resolved posting.

## 9) Bank architecture (correction #5)

### 9.1 MVP interface (read-only)

`BankDataProvider` methods:
- `getAccounts`
- `getBalance`
- `getTransactions`
- `refreshConnection`
- `disconnect`

No `createPayment` in this interface.

`ManualProvider` is the MVP default and only provider used.

`export interface PaymentInitiationPort { initiatePayment(request: PaymentInitiationRequest): Promise<never>; }`
`export interface PaymentInitiationRequest { readonly provider: string; readonly payload: Record<string, string | number | boolean>; }`

`export type PaymentInitiationPortUnavailable = "PaymentInitiationPort intentionally unavailable in MVP"`

### 9.2 Future providers
- NationsTrust, HNB, CommercialBank.
- OAuth/API only where official.
- Passwords/PIN/OTP never stored.
- No token persistence in MVP.

Sync dedupe:
- provider transaction id primary strategy
- fallback fingerprint strategy
- pending-to-posted reconciliation support
- conflict review required before overwriting.

## 10) Notifications, outbox, idempotency (correction #4)

Delivery stack:
- `Notification` domain: requested logical notification.
- `NotificationDelivery`: concrete attempt payload + state + retry policy + signing info.
- `OutboxEvent`: transactional event queue with version + expected state transition.
- Optional `InboxEvent` if inbound webhooks are needed later.

Required requirements:
- Unique idempotency keys per notification type and entity version.
- State + version CAS in every handler.
- Late/stale QStash deliveries produce `STALE` outcome and no state mutation.
- Current and next signing key ring maintained for verification.
- Retry policy:
  - backoff capped
  - max attempts
  - dead-letter for repeated failures.
- Push requires explicit browser permission; if denied, in-app fallback cards are shown.

At most one routine notification per local day unless critical thresholds crossed:
- Crossings at 70/85/100/critical milestone can produce additional notifications and are allowed as exceptions.

## 11) UI and copy constraints

- No shameful or generic motivational copy.
- Factual copy pattern: `Budget exceeded by Rs.1,240.` and `Safe-to-spend after next payday is Rs.8,420.`.
- Dashboard cards include:
  - SAFE TO SPEND until next salary
  - Exit Fund amount/progress/next milestone
  - category cards: Transport, Food Delivery, Food, Subscriptions, Personal (Food Delivery emphasized)
  - MONEY YOU DIDN'T SPEND
  - Upcoming 7/30 days
  - emergency and overspending interventions.
- Raw bank balance is never displayed as safe-to-spend.

## 12) Security, trust boundaries, and threat model

- HTTPS-only.
- Auth via Auth.js GitHub OAuth.
- Authorize by immutable numeric `providerAccountId` and provider name, not username.
- Centralized authorization checks in DAL/service layer before read/write.
- Minimal GitHub scopes.
- Unsafe account linking disabled.
- Secure cookies and CSRF protection.
- Server-only secrets and token encryption.
- Rate limiting for write endpoints and import endpoints.
- Input validation for all user-facing payloads.
- No secret/full account numbers in logs.
- Audit log for every financial mutation.
- Authenticated routes are dynamic and `no-store` cache policy.
- Service worker caches only versioned static shell assets, purges on logout, never queues financial writes.
- Financial writes are online-only; client IDs are idempotent to support safe retries.

## 13) Error handling and resilience

- Domain-level validation errors (422) must include machine-readable codes.
- Concurrency/conflict errors (409) for stale version.
- Auth errors (401/403) for scope mismatch.
- QStash stale delivery (409/410) treated as idempotent no-op.
- Cron or provider timeout:
  - retry with idempotent keys
  - move to dead letter after repeated failures and surface in admin check-in.

## 14) Testing strategy and traceability

Mandatory test families:
1. Unit: financial calculations, state machines, money math, merchant matching.
2. Property: ledgers, idempotency, no overlap subtraction, reversal semantics.
3. Integration/db: constraint checks, CAS transitions, provider dedupe, import conflict handling.
4. Component: dashboard KPI blocks, Add sheet, paycheck/impulse interactions.
5. Playwright critical flows: auth, paycheck reserve+allocate, impulse, safe-to-spend update, CSV import preview/commit, notification states.
6. Security: ownership leaks, route auth checks, CSRF.

### Requirement traceability approach

Use IDs in a shared matrix with:
- Contract section
- Test ID
- Plan task
- Gate command

Example:
- `REQ-DEFAULT-INCOME`: id `WTS-101`, task `T04`, test `finance_safe_to_spend.test.ts`.
- `REQ-IMPULSE-COOLDOWN`: id `WTS-205`, task `T08`, test `impulse_cooldown.test.ts`.
- `REQ-NOTIF-OUTBOX`: id `WTS-304`, task `T10`, test `notification_outbox.test.ts`.

## 15) Deployment, environment, and operations (correction #11)

- Repo lives in private `thiva2k/governor`.
- Source branch for implementation: `feat/governor-mvp`.
- Commit authoring requirement:
  - `thiva2k <178917250+thiva2k@users.noreply.github.com>`
- Deploy target: Vercel Hobby-compatible production tier.
- Environment isolation:
  - local/dev/staging/prod secrets strictly separated.
- Cron:
  - production-only for routine reconciliation/check-and-repair jobs;
  - preview/staging should log synthetic "would-run" markers only.
- Cron timing tolerance expected:
  - accept jitter and delayed fire-up windows; computations must be idempotent and tolerate late invocations.
- Notification timing and correctness:
  - QStash powers precise/delayed impulse callbacks;
  - routine notifications stay configurable and must not depend on exact wake time for correctness;
  - correctness is enforced by `dueAt`, state/version, and idempotency keys.
- Vercel tier:
  - document selected tier before merge and include capacity assumptions in README.
- Pooling and migration ownership:
  - Prisma migrations are serialized and executed with exclusive migration ownership checks.
- Backup & rollback:
  - DB backup policy documented before release.
  - Rollback process references migration down scripts + schema snapshot.
- Smoke checks after production deployment:
  - authenticated synthetic handler probe
  - basic dashboard load
  - latest background dispatch marker exists
  - safe-to-spend route returns finite decimal.

## 16) Requirement-to-test traceability matrix (defaults + deliverables)

| ID | Requirement | Design/Test obligation |
| --- | --- | --- |
| DEF-001 | Monthly income default 80,000 | default loader in settings + settings edit test |
| DEF-002 | Commercial Bank spending account default | account seed + selected account tests |
| DEF-003 | HNB protected savings default | protected flag and hidden-dashboard option tests |
| DEF-004 | Transport 18,000 | budget seed + category progress tests |
| DEF-005 | Food Delivery 10,000 | budget seed + category tests |
| DEF-006 | Internet 2,500 | budget seed + category tests |
| DEF-007 | Phone 2,500 | budget seed + category tests |
| DEF-008 | ChatGPT 7,000 | budget seed + merchant rule tests |
| DEF-009 | Uber One 599 | budget seed + merchant rule tests |
| DEF-010 | Food/aunt 10,000 | budget seed + transfer/savings interaction tests |
| DEF-011 | Exit Fund target 100,000 with current amount 20,000 | savings goal target default tests |
| DEF-011a | Editable monthly savings target 20,000, distinct from goal target | settings schema, action, and persistence tests |
| DEF-012 | Koko final 2,700 then disabled | lifecycle goal-state test |
| DEF-013 | Aunt obligation 5,000 | recurring/encumbrance seeded obligation test |
| DEF-014 | Milestones 100k/250k/500k manual confirm | state transition + review test |
| DEF-015 | Impulse thresholds and editability | schema + cooldown recompute tests |
| DEF-016 | Seed transaction amounts | seed fixture assertions |
| DEL-001 | Working auth + deployable app | auth integration + Vercel production smoke |
| DEL-002 | PostgreSQL schema/migrations | db introspection and migration tests |
| DEL-003 | Seed script | seed run and assertions |
| DEL-004 | Responsive dashboard | component/visual tests |
| DEL-005 | Notification scheduling | outbox/inbox and cron tests |
| DEL-006 | Deterministic budgeting engine | safe-to-spend property and budget tests |
| DEL-007 | Impulse workflow | state transition + analytics tests |
| DEL-008 | CSV import lifecycle | preview/commit/conflict tests |
| DEL-009 | PWA manifest/service worker/icons | static asset and SW runtime checks |
| DEL-010 | Unit tests financial calculations | full unit suite required |
| DEL-011 | DB integration tests | transaction integrity tests |
| DEL-012 | Component tests + Playwright critical flows | e2e smoke suite |
| DEL-013 | Typecheck/lint/build gates | CI gate verification |
| DEL-014 | No overlap/double subtraction | property tests from §5 |
| DEL-015 | Notification stale rejection | outbox state machine tests |
