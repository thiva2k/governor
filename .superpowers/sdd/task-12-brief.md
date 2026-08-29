# Task 12 — Impulse cooldown, restraint analytics, and daily check-in

Base commit: `f2d1437`.

Work only in `/home/thiva/Apps/governor/.worktrees/task12-impulse` on `feat/task12-impulse`.

## Exact production scope

- `src/lib/domain/impulse.ts`
- `src/lib/app/impulse/impulse-state-machine.ts`
- `src/lib/app/impulse/impulse-service.ts`
- `src/lib/app/impulse/impulse-analytics.ts`
- `src/lib/checkin/daily-checkin.ts`
- `src/lib/checkin/checkin-service.ts`
- `prisma/schema.prisma` and one forward-only migration only for the required check-in answer/reason/timestamp fields or narrowly required impulse lifecycle data

## Exact RED scope

- `tests/unit/app/impulse/impulse-state-machine.test.ts`
- `tests/unit/app/impulse/impulse-analytics.test.ts`
- `tests/unit/app/checkin/daily-checkin.test.ts`
- `tests/integration/impulse/impulse-route.test.ts`

Do not place tests under `src/`; the plan's `src/lib/app/impulse/impulse-route.test.ts` entry is superseded by the integration path above.

## Cooldown rules and state machine

- Validate positive exact-decimal LKR amounts, non-empty item and reason, owner/category ownership, UTC instants, UUIDs, expected state/version, and a trusted validated cooldown policy from editable UserSettings. Never hard-code policy in command logic; seed/default policy may contain the product defaults.
- Default policy boundaries: `< 2,000` is an explicitly optional 30-minute cooldown; `2,000 <= amount < 5,000` is 2 hours; `5,000 <= amount <= 15,000` is 24 hours; `> 15,000` is 72 hours. Optional cooldown requires a conscious caller choice; skipping it moves directly to the decision state rather than silently recording a wait.
- Configurable tiers must be ordered, non-overlapping, exhaustive, and durations/count limits bounded. Malformed policy fails closed.
- Lifecycle: `CREATED -> PENDING` (or `DECISION` only for declined optional wait); due callback moves `PENDING/EXTENDED -> DECISION` only when `now >= dueAt`; early, stale-state, stale-version, cross-owner, and replay callbacks do not mutate state or emit duplicate events.
- From `DECISION`, explicit actions are BUY→`BOUGHT`, SKIP→`SKIPPED`, EXTEND WAIT→`EXTENDED`. Extension requires a positive configured duration, increments `extensionCount`, updates dueAt from the decision instant, and is bounded by configurable maximum count. BUY/SKIP before decision are rejected. Terminal states cannot transition.
- Timeout after a configurable decision window moves `DECISION -> EXPIRED`; it is a deterministic abandonment, never a purchase. Every persisted transition is owner/state/version CAS with version+1, complete AuditLog and OutboxEvent creates, and stable idempotency keys.
- Service output must contain schema-executable creates/CAS descriptors and scheduled notification intent without calling a payment API or creating a financial posting for BUY. The later expense-entry flow remains explicit.

## Analytics

- From trusted owner-scoped impulse snapshots calculate: total entries; bought count; abandoned count (`SKIPPED + EXPIRED`); exact total money avoided; exact average cooling-off elapsed time; largest avoided purchase.
- Avoided money includes only terminal `SKIPPED/EXPIRED` entries and never BUY, active, malformed, cross-owner, or duplicate records. Deduplicate by impulse ID and fail closed on conflicting duplicates.
- Cooling elapsed is exact nonnegative duration from `createdAt` to `decidedAt` for terminal decisions with valid timestamps. Define zero-data results explicitly and deterministically.
- Expose `MONEY YOU DIDN'T SPEND` as a decimal result only; formatting as `Rs.` belongs to UI.

## Daily check-in

- Store exactly one answer per user/local financial date: `followedPlan` boolean, optional reason enum (`UNEXPECTED_EXPENSE`, `IMPULSE_PURCHASE`, `TRANSPORT`, `FOOD`, `EMERGENCY`, `OTHER`), optional notes, and submitted UTC instant.
- A NO answer requires a reason; YES forbids a deviation reason. Notes are trimmed and length-bounded. Store facts without shame-oriented copy.
- Default availability is evening in the user's validated IANA zone; evaluate UTC `now` against a configurable local wall-time opening and local-date closing. Handle Asia/Colombo correctly and reject nonexistent/ambiguous invalid schedule inputs. Do not permit future-date or duplicate submissions.
- The untrusted request contains identifiers/answer only; the service receives a separately trusted owner-scoped settings/existing-check-in snapshot. Create complete audit/outbox descriptors and rely on the database unique `(userId,effectiveLocalDate)` constraint for concurrent duplicate protection.

## TDD and verification

1. Read/follow `karpathy-guidelines` and `rtk-tdd`; use RTK for supported shell commands.
2. Commit all RED tests before production changes and preserve actual failing evidence.
3. Implement the smallest GREEN behavior and refactor only while green.
4. If schema changes, generate Prisma client, add a forward-only migration, validate and run it on disposable PostgreSQL 16.
5. Run focused tests, full unit/integration suites, typecheck, lint, Prisma validate, and production webpack build.
6. Force-add `.superpowers/sdd/task-12-report.md` with RED/GREEN output, command results, migration evidence, risks, and commit IDs.
7. Separate RED, GREEN, and report commits; stage only Task 12 files.
8. Exact author and committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
9. Do not push and do not merge.

