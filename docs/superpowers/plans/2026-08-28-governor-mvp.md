# Governor MVP Implementation Plan

**Date:** 2026-08-28  
**Branch target:** `feat/governor-mvp`  
**Type:** Documentation-only planning handoff for isolated agents

## Plan header

### Goal
Deliver a production-safe MVP for a private, mobile-first financial-discipline PWA with deterministic financial math, auditable state transitions, and a Vercel Hobby-compatible delivery footprint.

### Architecture
- Next.js App Router with `src/app` routes and server actions
- Domain-first code under `src/lib/domain`
- Transaction orchestration in `src/lib/app`
- Ownership-aware data access in `src/lib/dal`
- PostgreSQL + Prisma persistence under `prisma`
- Background execution through Vercel Cron + QStash where needed

### Tech stack
- Next.js (current stable), React, strict TypeScript
- Tailwind CSS, shadcn-compatible design tokens
- Prisma ORM and `@prisma/client`
- Auth.js with `src/app/api/auth/[...nextauth]/route.ts`
- Vitest, Testing Library, Playwright
- ESLint, Prisma validation/migration tooling

### Global constraints
- private, single-user usage model with no user-facing secrets or credential storage
- strict TypeScript end-to-end
- no destructive database mutation for financial records
- no bank token persistence in MVP
- transfers are read-only in BankDataProvider
- all writes are idempotent and online-only
- no credit-like or auto-commit silent writes

### Required sub-skill handoff
- Domain state-machine and money math subagent
- Data model and migration subagent
- Auth/infrastructure subagent
- PWA and screen-level subagent
- Verification/CI subagent

## Package scripts baseline

- `pnpm lint` → `eslint .`
- `pnpm typecheck` → `tsc --noEmit`
- `pnpm test:unit` → `vitest run tests/unit`
- `pnpm test:integration` → `vitest run tests/integration`
- `pnpm test:components` → `vitest run tests/components`
- `pnpm test:e2e` → `playwright test tests/e2e`
- `pnpm build` → `next build`

## Independent review corrections mapping

- 1: Safe-to-spend and posting semantics are implemented in Tasks 6–7.
- 2: Time model split into Instant/LocalDate/routine wall-time in Task 2 and schema mappings in Task 3.
- 3: Auth identity and authorization checks are implemented in Tasks 4 and 5.
- 4: Notification outbox/state machine precedes schedule handlers in Task 13.
- 5: Bank read interface remains read-only and isolated in Task 14.
- 6: Concrete schema and transition constraints are enforced in Task 3.
- 7: Balanced posting ledger and transfer neutrality in Task 6.
- 8: CSV lifecycle and conflict/retry model in Task 11.
- 9: State tables and guards in Task 8 and Task 9.
- 10: Weekly insights algorithm in Task 16.
- 11: Vercel + environment constraints in Tasks 1, 13, and 16.
- 12: SW cache/version and online-only writes in Task 15.
- 13: Merchant rule ordering and safe-regex in Task 10.
- 14: Requirement-to-test traceability and gates in Task 16.

## Sequential tasks (16 total)

### Task 01 — Foundation scaffold and baseline tooling

**Exact files**
- `package.json`
- `pnpm-lock.yaml`
- `.gitignore`
- `AGENTS.md`
- `tsconfig.json`
- `next.config.mjs`
- `eslint.config.mjs`
- `postcss.config.mjs`
- `tailwind.config.ts`
- `prisma/schema.prisma`
- `src/app/layout.tsx`
- `src/app/page.tsx`
- `src/app/globals.css`
- `src/app/icon.tsx`
- `src/lib/theme/tokens.css`
- `src/lib/env.ts`
- `vitest.config.ts`
- `playwright.config.ts`
- `.env.example`
- `.github/workflows/ci.yml`
- `README.md`

**Dependency commands**
- `pnpm add next react react-dom`
- `pnpm add -D typescript @types/node @types/react @types/react-dom`
- `pnpm add -D tailwindcss postcss autoprefixer eslint eslint-config-next`
- `pnpm add -D vitest @testing-library/react @testing-library/dom @testing-library/user-event`
- `pnpm add -D @playwright/test`
- `pnpm add -D prisma @prisma/client`
- `pnpm add -D zod`

**Task checklist**
- [ ] Generate or update strict TypeScript settings
- [ ] Add Tailwind with `src/lib/theme/tokens.css` design variables for shadcn-compatible tokens
- [ ] Add ESLint config, test configs, and baseline CI workflow
- [ ] Add Prisma project config baseline and environment-variable validation helper
- [ ] Add `.env.example` with all documented runtime env var names
- [ ] Add an initial shell route set so later RED commands execute

**Exact files for RED test**
- `tests/bootstrap/foundation.test.ts`
- `tests/e2e/bootstrap.spec.ts`

**RED test**
- `pnpm test:unit tests/bootstrap/foundation.test.ts`
- `pnpm test:e2e tests/e2e/bootstrap.spec.ts`

**Expected RED result**
- one or both commands fail because task-targeted domain and route files are not implemented yet.

**GREEN test**
- same commands after scaffold tasks are implemented

**Broader verification**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`

### Task 02 — Domain primitives and contract types

**Exact files**
- `src/lib/domain/time.ts`
- `src/lib/domain/money.ts`
- `src/lib/domain/domain-types.ts`

**Representative interfaces**
- `export interface TimeContext { readonly instant: string; readonly localDate: string; readonly zone: string; }`
- `export interface MoneyValue { readonly raw: string; add(other: MoneyValue): MoneyValue; subtract(other: MoneyValue): MoneyValue; multiply(multiplier: string): MoneyValue; percentOf(total: MoneyValue): string; }`

**Task checklist**
- [ ] Add decimal-safe `MoneyValue` class with explicit rounding policy
- [ ] Add immutable Instant/LocalDate helpers with Asia/Colombo helpers
- [ ] Add zero-denominator behavior that returns `0.00` and logs a validation event

```ts
import Decimal from "decimal.js";

export class MoneyValue {
  private readonly decimal: Decimal;

  constructor(raw: string) {
    this.decimal = new Decimal(raw);
  }

  static parse(input: string | number): MoneyValue {
    return new MoneyValue(new Decimal(input).toFixed(2));
  }

  add(other: MoneyValue): MoneyValue {
    return new MoneyValue(this.decimal.add(other.decimal).toFixed(2));
  }

  subtract(other: MoneyValue): MoneyValue {
    return new MoneyValue(this.decimal.sub(other.decimal).toFixed(2));
  }

  percentOf(total: MoneyValue): string {
    if (total.decimal.eq(0)) return "0.00";
    return this.decimal.mul(100).div(total.decimal).toFixed(2);
  }

  toString(): string {
    return this.decimal.toFixed(2);
  }
}
```

**Exact files for RED test**
- `tests/unit/domain/money.test.ts`
- `tests/unit/domain/time.test.ts`

**RED test**
- `pnpm test:unit tests/unit/domain/money.test.ts tests/unit/domain/time.test.ts`

**Expected RED result**
- failing module/test implementation errors.

**GREEN test**
- `pnpm test:unit tests/unit/domain/money.test.ts tests/unit/domain/time.test.ts`

**Broader verification**
- `pnpm lint`
- `pnpm typecheck`

### Task 03 — Prisma schema, migrations, and seed baseline

**Exact files**
- `prisma/schema.prisma`
- `prisma/migrations/20260828_init_governor_mvp/migration.sql`
- `prisma/seed.ts`

**Task checklist**
- [ ] Define all contract tables and relations for core, auth, and background state tables
- [ ] Add Prisma enums for financial states and notification lifecycle
- [ ] Add indexes and ownership columns for scoped reads/writes
- [ ] Add safe checks where Prisma cannot express constraints
- [ ] Add seed defaults from product contract and defaults contract IDs

**Exact files for RED test**
- `tests/integration/schema-smoke.test.ts`

**RED test**
- `pnpm exec prisma validate`
- `pnpm test:integration tests/integration/schema-smoke.test.ts`

**Expected RED result**
- validation or migration baseline tests fail until migration+seed are complete.

**GREEN test**
- `pnpm exec prisma migrate dev --name governor_mvp_init`
- `pnpm exec prisma migrate status --schema prisma/schema.prisma`
- `pnpm test:integration tests/integration/schema-smoke.test.ts`

**Broader verification**
- `pnpm exec prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`
- `pnpm exec prisma format`

### Task 04 — Auth.js adapter, `auth.ts`, `proxy.ts`, and callback route

**Exact files**
- `auth.ts`
- `src/app/api/auth/[...nextauth]/route.ts`
- `src/lib/auth/callback.ts`
- `src/lib/auth/proxy.ts`
- `src/lib/auth/session.ts`
- `src/lib/auth/identity.ts`

**Constraints**
- no `src/lib/api/_middleware.ts`
- no OAuth callback route assumptions before Task 04

**Exact files for RED test**
- `tests/unit/auth/auth-route.test.ts`
- `tests/unit/auth/proxy.test.ts`

**RED test**
- `pnpm test:unit tests/unit/auth/auth-route.test.ts tests/unit/auth/proxy.test.ts`
- Expected failing result: route and callback contract absent.

**Task checklist**
- [ ] Wire `auth.ts` for Next.js App Router conventions
- [ ] Add `src/app/api/auth/[...nextauth]/route.ts`
- [ ] Add `proxy.ts` for token/session boundary behavior
- [ ] Add immutable numeric GitHub identity extraction
- [ ] Keep callback logic read-only with explicit provider allow-list

**GREEN test**
- `pnpm test:unit tests/unit/auth/auth-route.test.ts tests/unit/auth/proxy.test.ts`

**Broader verification**
- `pnpm test:integration tests/integration/auth-session.test.ts`

### Task 05 — DAL ownership policy and authorized route handlers

**Exact files**
- `src/lib/policy/owner-policy.ts`
- `src/lib/policy/server-action-auth.ts`
- `src/lib/dal/transaction-repo.ts`
- `src/lib/dal/account-repo.ts`
- `src/lib/dal/notification-repo.ts`
- `src/app/(app)/transactions/actions.ts`

**Exact files for RED test**
- `tests/unit/policy/owner-policy.test.ts`
- `tests/unit/app/actions-authorize.test.ts`

**RED test**
- `pnpm test:unit tests/unit/policy/owner-policy.test.ts tests/unit/app/actions-authorize.test.ts`
- Expected failing result: unauthorized writes not blocked and helper policy missing.

**Task checklist**
- [ ] Add explicit authorization checks in DAL and Server Actions
- [ ] Add helper utilities for read/write ownership checks
- [ ] Add no-store and cache headers in route handlers where needed
- [ ] Add audit event emission stubs for all mutating paths

**GREEN test**
- `pnpm test:unit tests/unit/policy/owner-policy.test.ts tests/unit/app/actions-authorize.test.ts`

**Broader verification**
- `pnpm test:unit tests/unit`

### Task 06 — Balanced posting ledger and deterministic reversals

**Exact files**
- `src/lib/domain/ledger.ts`
- `src/lib/app/transactions/transaction-service.ts`
- `src/lib/app/transactions/transaction-schemas.ts`
- `src/lib/app/transactions/transaction-state.ts`

**Exact files for RED test**
- `tests/unit/domain/ledger.test.ts`
- `tests/unit/app/transactions/transaction-service.test.ts`

**Task checklist**
- [ ] Enforce balanced posting arithmetic for every transaction header
- [ ] Ensure transfer postings are non-revenue neutral in KPI and safe-to-spend
- [ ] Add reversal and partial settlement semantics with versioned rows
- [ ] Add pending state transitions without unsafe mutation

**GREEN test**
- `pnpm test:unit tests/unit/domain/ledger.test.ts tests/unit/app/transactions/transaction-service.test.ts`

**Broader verification**
- `pnpm test:integration tests/integration/ledger.test.ts`

### Task 07 — Safe-to-spend engine and encumbrance guards

**Exact files**
- `src/lib/domain/safe-to-spend.ts`
- `src/lib/app/safe-to-spend/calculate-safe-to-spend.ts`
- `src/lib/app/safe-to-spend/safe-to-spend.test.ts`

**Exact files for RED test**
- `tests/unit/app/safe-to-spend.test.ts`

**Task checklist**
- [ ] Compute safe-to-spend from cleared spending postings only
- [ ] Deduct recurring due, reserved allocations, and safety buffer exactly once
- [ ] Keep pending amounts visible but out-of-calculation
- [ ] Persist versioned recompute markers for idempotence

**GREEN test**
- `pnpm test:unit tests/unit/app/safe-to-spend.test.ts`

**Broader verification**
- `pnpm test:unit tests/unit/domain`

### Task 08 — Payday workflow and savings-goal state machine

**Exact files**
- `src/lib/domain/payday.ts`
- `src/lib/app/payday/payday-state-machine.ts`
- `src/lib/app/payday/payday-service.ts`
- `src/lib/domain/savings-goal.ts`
- `src/lib/app/savings-goals/savings-goal-state-machine.ts`
- `src/lib/app/savings-goals/savings-goals.test.ts`

**Exact files for RED test**
- `tests/unit/app/payday/payday-state-machine.test.ts`
- `tests/unit/app/savings-goals/savings-goal-state-machine.test.ts`

**Task checklist**
- [ ] Add explicit state transitions with version checks for payday cycles
- [ ] Enforce income >= allocation total guard and reservation semantics
- [ ] Add savings-goal lifecycle states and milestone manual confirmation
- [ ] Add explicit state for hidden/visible protected savings rendering

**GREEN test**
- `pnpm test:unit tests/unit/app/payday/payday-state-machine.test.ts tests/unit/app/savings-goals/savings-goal-state-machine.test.ts`

**Broader verification**
- `pnpm test:unit tests/unit/app/payday tests/unit/app/savings-goals`

### Task 09 — Recurring occurrences, budgets, and overspending interventions

**Exact files**
- `src/lib/domain/recurring.ts`
- `src/lib/app/recurring/recurring-service.ts`
- `src/lib/domain/budget.ts`
- `src/lib/app/budget/budget-service.ts`
- `src/lib/app/budget/budget-state-machine.ts`
- `src/lib/app/emergency/emergency-policy.ts`

**Exact files for RED test**
- `tests/unit/app/recurring/recurring.test.ts`
- `tests/unit/app/budget/budget-state-machine.test.ts`
- `tests/unit/app/emergency/policy.test.ts`

**Task checklist**
- [ ] Add recurring occurrence lifecycle and due-generation behavior
- [ ] Add budget envelopes with deterministic category encumbrance updates
- [ ] Add overspending intervention policies keyed to buffer and safe-to-spend
- [ ] Add emergency mode transitions tied to threshold breaches

**GREEN test**
- `pnpm test:unit tests/unit/app/recurring/recurring.test.ts tests/unit/app/budget/budget-state-machine.test.ts tests/unit/app/emergency/policy.test.ts`

**Broader verification**
- `pnpm test:integration tests/integration/recurring-budget.test.ts`

### Task 10 — Merchant rule engine and deterministic categorization

**Exact files**
- `src/lib/domain/merchant-rule.ts`
- `src/lib/app/transactions/categorize.ts`
- `src/lib/app/transactions/category-override.ts`
- `prisma/schema.prisma`

**Exact files for RED test**
- `tests/unit/app/transactions/merchant-rule.test.ts`
- `tests/unit/app/transactions/categorization-overrides.test.ts`

**Task checklist**
- [ ] Add deterministic matcher ordering with stable sorting rules
- [ ] Add normalization and bounded regex validation
- [ ] Add manual reclassification persistence and precedence
- [ ] Seed deterministic defaults for transport/food/utility rules

**GREEN test**
- `pnpm test:unit tests/unit/app/transactions/merchant-rule.test.ts tests/unit/app/transactions/categorization-overrides.test.ts`

**Broader verification**
- `pnpm test:integration tests/integration/merchant-rules.test.ts`

### Task 11 — CSV import batch lifecycle and conflict/retry

**Exact files**
- `src/lib/app/import/import-service.ts`
- `src/lib/app/import/import-mapper.ts`
- `src/lib/app/import/import-parser.ts`
- `src/lib/app/import/import-lifecycle.ts`
- `src/lib/app/import/import-lifecycle.test.ts`
- `prisma/schema.prisma` (ImportBatch/ImportRow extensions)

**Exact files for RED test**
- `tests/integration/import/import-lifecycle.test.ts`

**Task checklist**
- [ ] Add upload, mapping, validation, preview, and commit stages
- [ ] Add locale-aware parser for Sri Lankan date and decimal formats
- [ ] Add per-row conflict status model and conflict-review lock
- [ ] Add pending-to-posted reconciliation path with provider/fallback hash dedupe

**GREEN test**
- `pnpm test:integration tests/integration/import/import-lifecycle.test.ts tests/unit/app/import/import-parser.test.ts`

**Broader verification**
- `pnpm test:integration tests/integration/import`

### Task 12 — Impulse workflow, daily check-in, and cooldown analytics

**Exact files**
- `src/lib/domain/impulse.ts`
- `src/lib/app/impulse/impulse-state-machine.ts`
- `src/lib/app/impulse/impulse-service.ts`
- `src/lib/app/impulse/impulse-analytics.ts`
- `src/lib/checkin/daily-checkin.ts`
- `src/lib/checkin/checkin-service.ts`
- `src/lib/app/impulse/impulse-route.test.ts`
- `tests/unit/app/impulse/impulse-state-machine.test.ts`
- `tests/unit/app/checkin/daily-checkin.test.ts`

**Task checklist**
- [ ] Add BUY/SKIP/EXTEND decisions with versioned state machine and cooldown policy
- [ ] Add late-callback stale detection using expected state/version
- [ ] Add daily check-in command and lockout windows
- [ ] Add avoided-money and cooldown analytics output

**GREEN test**
- `pnpm test:unit tests/unit/app/impulse/impulse-state-machine.test.ts tests/unit/app/checkin/daily-checkin.test.ts`

**Broader verification**
- `pnpm test:integration tests/integration/impulse`

### Task 13 — Notifications outbox, delivery state, push subscription storage, and fallback

**Exact files**
- `src/lib/domain/notification.ts`
- `src/lib/app/notifications/notification-service.ts`
- `src/lib/app/notifications/outbox-dispatcher.ts`
- `src/lib/app/notifications/push-subscription.ts`
- `src/lib/app/notifications/push-permission.ts`
- `src/lib/app/notifications/inapp-fallback.ts`

**Exact files for RED test**
- `tests/unit/notifications/notification-outbox.test.ts`
- `tests/unit/notifications/push-subscription.test.ts`
- `tests/unit/notifications/inapp-fallback.test.ts`

**Task checklist**
- [ ] Persist notification intent and outbox state machine with expected state/version CAS
- [ ] Add stale-delivery rejection logic without state mutation
- [ ] Add push-permission UX paths and durable subscription persistence
- [ ] Add in-app fallback card behavior when permission is denied

**GREEN test**
- `pnpm test:unit tests/unit/notifications/notification-outbox.test.ts tests/unit/notifications/push-subscription.test.ts tests/unit/notifications/inapp-fallback.test.ts`

**Broader verification**
- `pnpm test:integration tests/integration/notifications`

### Task 14 — Bank provider abstractions and sync contracts (MVP read-only)

**Exact files**
- `src/lib/bank/bank-provider.ts`
- `src/lib/bank/manual-provider.ts`
- `src/lib/bank/dedupe.ts`
- `src/lib/bank/sync-contract.ts`
- `src/lib/bank/provider-types.ts`
- `src/lib/bank/bank-provider.test.ts`

**Representative contracts**
- `export interface BankDataProvider { getAccounts(userId: string): Promise<Account[]>; getBalance(accountId: string): Promise<MoneyValue>; getTransactions(accountId: string, from: string, to: string): Promise<RawTransaction[]>; refreshConnection(connectionId: string): Promise<void>; disconnect(connectionId: string): Promise<void>; }`
- `export interface PaymentInitiationPort { initiatePayment(request: PaymentInitiationRequest): Promise<never>; }`
- `export interface PaymentInitiationRequest { readonly provider: string; readonly payload: Record<string, string | number | boolean>; }`
- `export type PaymentInitiationPortUnavailable = "PaymentInitiationPort is intentionally unavailable in MVP"`

**Task checklist**
- [ ] Keep `BankDataProvider` strictly read-only for MVP
- [ ] Add sync DTO and dedupe contract
- [ ] Keep `ManualProvider` as default and first-class provider
- [ ] Document `PaymentInitiationPort` as explicit future type not exposed to background execution contexts

**Exact files for RED test**
- `tests/unit/bank/bank-provider.test.ts`
- `tests/unit/bank/dedupe.test.ts`

**GREEN test**
- `pnpm test:unit tests/unit/bank/bank-provider.test.ts tests/unit/bank/dedupe.test.ts`

### Task 15 — PWA shell and registration, offline cache baseline

**Exact files**
- `public/manifest.webmanifest`
- `public/sw.js`
- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `src/components/pwa/service-worker-registrar.tsx`
- `src/components/pwa/install-banner.tsx`
- `src/components/navigation/bottom-nav.tsx`
- `src/app/layout.tsx`
- `src/app/globals.css`

**Exact files for RED test**
- `tests/components/pwa/service-worker.test.tsx`
- `tests/e2e/pwa/pwa-shell.spec.ts`

**Task checklist**
- [ ] Remove legacy service worker installer entrypoint and mount SW through `src/components/pwa/`
- [ ] Add versioned cache manifest in `public/sw.js`
- [ ] Add installability metadata in manifest and icons
- [ ] Add shell-level layout and shell-only tests
- [ ] Add `vercel.json` for runtime headers and routing baseline

**Broader verification**
- `pnpm test:unit tests/unit/pwa`
- `pnpm test:e2e tests/e2e/pwa/pwa-shell.spec.ts`

### Task 16 — Feature screens, forms/actions, weekly review, and final gates

**Exact files**
- `src/app/(app)/dashboard/page.tsx`
- `src/app/(app)/transactions/page.tsx`
- `src/app/(app)/budgets/page.tsx`
- `src/app/(app)/goals/page.tsx`
- `src/app/(app)/payday/page.tsx`
- `src/app/(app)/recurring/page.tsx`
- `src/app/(app)/checkin/page.tsx`
- `src/app/(app)/weekly-review/page.tsx`
- `src/app/(app)/accounts/page.tsx`
- `src/app/(app)/settings/page.tsx`
- `src/app/(app)/add/page.tsx`
- `src/app/(app)/dashboard/actions.ts`
- `src/app/(app)/transactions/actions.ts`
- `src/app/(app)/budgets/actions.ts`
- `src/app/(app)/goals/actions.ts`
- `src/app/(app)/payday/actions.ts`
- `src/app/(app)/recurring/actions.ts`
- `src/app/(app)/settings/actions.ts`
- `src/app/(app)/checkin/actions.ts`
- `src/lib/dashboard/dashboard-service.ts`
- `src/lib/transactions/transaction-form.ts`
- `src/lib/budget/budget-form.ts`
- `src/lib/goals/goal-form.ts`
- `src/lib/checkin/weekly-review.ts`
- `src/lib/checkin/weekly-review-service.ts`
- `src/lib/checkin/checkin-state.ts`
- `src/lib/settings/settings-form.ts`
- `README.md`
- `VERCEL.md`
- `vercel.json`
- `tests/components/dashboard.test.tsx`
- `tests/components/budgets.test.tsx`
- `tests/components/weekly-review.test.tsx`
- `tests/unit/app/checkin/weekly-review.test.ts`
- `tests/e2e/features/task-flows.spec.ts`

**Task checklist**
- [ ] Add all required MVP routes including missing budgets and daily check-in
- [ ] Implement one data path + service per route
- [ ] Add forms for accounts/settings updates and route-level validation
- [ ] Add protected-savings hide option and settings editability in Settings and dashboard behavior
- [ ] Implement weekly review content with at least three deterministic insights
- [ ] Add tests proving non-card-only implementation for check-in and review

**Exact files for RED test**
- `tests/components/dashboard.test.tsx`
- `tests/components/weekly-review.test.tsx`
- `tests/e2e/features/task-flows.spec.ts`

**RED test**
- `pnpm test:components tests/components/dashboard.test.tsx tests/components/weekly-review.test.tsx`
- `pnpm test:e2e tests/e2e/features/task-flows.spec.ts`
- expected failing result: required routes/services/forms unavailable

**GREEN test**
- `pnpm test:components tests/components`
- `pnpm test:e2e tests/e2e/features/task-flows.spec.ts`

**Broader verification**
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:unit`
- `pnpm test:integration`
- `pnpm test:components`
- `pnpm test:e2e`
- `pnpm build`

## Final full-gate command set and expected evidence

```bash
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm test:integration
pnpm test:components
pnpm test:e2e
pnpm build
pnpm exec prisma validate
pnpm exec prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script
pnpm exec prisma migrate status
pnpm exec prisma migrate deploy
pnpm exec prisma db seed
```

Expected evidence format
- `pnpm lint`: no lint findings, `0` errors/warnings
- `pnpm typecheck`: no TS diagnostics
- `pnpm test:unit`: all green for core domain and service suites
- `pnpm test:integration`: migration/state-machine/service-contract suites green
- `pnpm test:components`: screen-level component suites green
- `pnpm test:e2e`: critical flow specs green on mobile emulation
- `pnpm build`: successful production build
- `prisma migrate status`: no unapplied migrations in target DB
- `prisma migrate deploy`: successful idempotent deploy in deployment DB
- `prisma db seed`: seeded defaults applied exactly once per bootstrapped environment

Completion rule
- do not mark the plan complete until full-gate evidence is freshly re-generated after the final merge and attached as immutable artifacts.

## Final manual checks (Vercel + iPhone)

- Deploy on Vercel Hobby-compatible tier only and document resource assumptions in README and `VERCEL.md`.
- Use QStash for precise/delayed impulse scheduling and configured routine notification delivery.
- Use Vercel Cron only as weekly-review/ reconciliation safety net with no core correctness dependency on exact trigger timestamp.
- Validate delivery correctness from `dueAt`, state version, and idempotency keys rather than fixed dispatch times.
- Run authenticated synthetic auth-handler tests in production.
- Run production smoke checks for dashboard, check-in, and notification marker visibility.
- Confirm callback handlers in production are production-only for money-moving routines.
- Confirm safe-to-spend remains stable after reload and negative values are rendered.

## Requirement-to-screen and task mapping

- Dashboard screen: Task 07, Task 16
- Transactions screen: Task 06, Task 05, Task 16
- Budgets screen: Task 09, Task 16
- Impulse screen: Task 12, Task 16
- Savings goals screen: Task 08, Task 16
- Payday screen: Task 08, Task 16
- Recurring screen: Task 09, Task 16
- Daily check-in screen: Task 12, Task 16
- Weekly review screen: Task 12, Task 16
- Accounts screen: Task 16
- Settings screen: Task 05, Task 16
- Add sheet: Task 16
