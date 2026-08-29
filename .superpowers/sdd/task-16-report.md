# Task 16 report — feature screens and mobile control room

## Commits and TDD evidence

- RED tests only: `f8d3d8e test(task16): define feature screen contracts`.
- GREEN/control-room implementation: `5a08f10 feat(task16): add financial control room routes`.
- Mutation correction RED/GREEN: `c44cef0` / `e080a0e` for transactions, CSV import, accounts, and full settings; `4b0290d` / `2d884cc` for budgets, impulse, goals, payday, recurring expenses, and check-ins.
- Financial correction RED/GREEN: `53b174c` / `11e72a0` for reserved payday encumbrances and numeric budget-intervention ordering.
- Final import/settings RED/GREEN: `c30bed0` / `f2b8139` for submitted CSV commit CAS, atomic preview dedupe claims, executed replace/metadata-merge conflict descriptors, settings retry preflight, Colombo transaction dates, and the Prisma-aware Vercel build command.

The final RED evidence from `c30bed0` is behavioral: a submitted CSV commit version was rejected as an unrecognized input rather than a stale CAS, and at `2026-08-29T20:00:00.000Z` the transaction form rendered the UTC date `2026-08-29` instead of Colombo's `2026-08-30`. The GREEN focused suite passes: import lifecycle contracts pass, the transaction-entry component passes, and typecheck/lint pass. Five new live-PostgreSQL effect tests are retained and skipped only because this worktree has no `DATABASE_URL`; no browser was downloaded.

## Route and data-path matrix

| Route | Authenticated server data path | Presentation/action status |
| --- | --- | --- |
| `/` | Auth proxy, then App Router redirect | Sends the owner to `/dashboard`. |
| `/dashboard` | `getDashboardViewModel` + Prisma owner filter | Safe-to-spend, budgets, upcoming totals, avoided money, and protected-savings omission. |
| `/transactions` | `getTransactionPageData` + transaction/import write services | Real history; owner-scoped Expense/Income/Transfer entry with balanced postings and idempotency; hydration-safe Asia/Colombo date default; CSV preview atomically claims dedupe keys, persists concurrent collisions for review, checks submitted commit CAS before financial effects, and executes reviewed replace/metadata-merge decisions atomically. |
| `/budgets` | `getBudgetPageData` + workflow mutation service | Monthly cleared-spending pace, Food Delivery priority, factual overage, and versioned budget-limit updates. |
| `/impulse` | `getImpulsePageData` + workflow mutation service | Create with deterministic cooldown; versioned BUY/SKIP/EXTEND decisions and persisted audit/outbox state. |
| `/goals` | `getGoalPageData` + workflow mutation service | Exit Fund/milestone visibility and explicit versioned milestone confirmation. |
| `/payday` | `getPaydayPageData` + workflow mutation service | Salary proposal and explicit allocation confirmation; never initiates a bank payment or transfer. |
| `/recurring` | `getRecurringPageData` + workflow mutation service | Owner-scoped obligations, exact 7/30 totals, versioned expense updates, and occurrence/payment state handling. |
| `/checkin` | `getCheckinPageData` + workflow mutation service | Asia/Colombo one-per-day YES/NO submission with conditional reason capture. |
| `/weekly-review` | `getWeeklyReviewViewModel` | Exact owner-scoped totals and exactly three deterministic insights. |
| `/accounts` | `getAccountsPageData` + account write service | Commercial/HNB-style semantics and owner-scoped create/update CAS; no credentials displayed or collected. |
| `/settings` | `createSettingsService` | Persisted income/buffer/emergency/category/default/cooldown/notification/visibility values with authenticated validation, versions, audit, and outbox; exact idempotency retries are no-ops and changed reuse is a conflict before stale/unique failures. |
| `/add` | Static real route | Native links to Expense, Income, Impulse Purchase, and Transfer paths. |
| `/more` | Static real route | Compact links to every secondary financial surface and install/help guidance. |

All financial route pages declare `dynamic = "force-dynamic"` and use centralized owner policy before reading data. DTOs serialize Prisma decimals with `toFixed(2)` before components receive them. `DashboardViewModel` has no protected `currentAmount` member when visibility is hidden.

## Security and trust boundaries

- Enabled actions treat `FormData` as untrusted: authenticate first, ignore caller owner authority, validate and normalize fields, apply owner/version/idempotency guards, persist atomically with `AuditLog` and `OutboxEvent`, then revalidate affected routes. Settings writes preflight their idempotency key plus canonical request fingerprint; exact retries do not mutate or emit duplicate audit/outbox rows, and changed reuse conflicts.
- Import preview uses the durable `ON CONFLICT DO NOTHING` claim protocol within its batch transaction, then creates a `CONFLICT` row if another batch already owns the provider/account fingerprint. Replace executes the existing reversal/CAS descriptor plus a balanced replacement transaction; metadata merge CAS-updates only `merchant` and `description`. Resolved rows stay user-locked and are eligible to finish their batch without duplicate financial effects.
- No balance uses client state, local persistence, optimistic mutation, or service-worker queue.
- Account credentials, full account numbers, DB errors, and OAuth tokens are not rendered or logged by these projections.
- Bank payment initiation remains intentionally unavailable; payday confirmation only records Governor allocations and suggestions.

## Documentation basis

- Current Next.js documentation queried through Context7: official `/vercel/next.js/v16.2.9` guidance for Server Action endpoint authorization, `revalidatePath`, redirect semantics, dynamic no-store data fetching, and serializable Server/Client component props.
- Current Auth.js documentation queried through Context7: official `/nextauthjs/next-auth` guidance for the exact production GitHub callback and stable `AUTH_REDIRECT_PROXY_URL` proxy pattern for Preview OAuth.
- Product/design basis: `docs/superpowers/specs/2026-08-28-governor-mvp-design.md` §§1–2, 11–14, 16 and Task 16 plan section.
- Deployment, iPhone installation, environment, notification placeholders, exact callback guidance, and the `prisma generate → prisma migrate deploy → next build --webpack` Vercel build workflow are in `README.md` and `VERCEL.md`. Seeding is explicit and never part of that build.

## Verification

| Gate | Final-import worktree evidence |
| --- | --- |
| `pnpm lint` | Pass after final-import GREEN. |
| `pnpm typecheck` | Pass after final-import GREEN, no diagnostics. |
| Focused import/settings/date suite | Pass: import contracts 4 passed; transaction-entry component 2 passed; the five new database effect cases are skipped without `DATABASE_URL`. |
| `pnpm test:unit` | Pass in this worktree before the docs-only commit: 36 files, 188 tests. Controller combined-head re-run remains pending. |
| `pnpm test:components` | Pass in this worktree before the docs-only commit: 9 files, 11 tests. Controller combined-head re-run remains pending. |
| `pnpm test:integration` | Not green in this environment: the pre-existing Auth.js adapter guard requires `AUTH_TEST_DATABASE_URL`; Task16 effect tests require `DATABASE_URL`. Run the full suite against a disposable PostgreSQL database. |
| `pnpm exec prisma validate` | Pass after final-import GREEN. Prisma generation required one approved shared-cache update and generated output remains ignored. |
| `pnpm exec prisma migrate diff`, `migrate deploy`, `migrate status`, `db seed` | Controller re-run pending against a disposable PostgreSQL database. The Vercel build command runs only generate/migrate/build; it never seeds. |
| `pnpm exec next build --webpack` | Local environment stopped before compilation because Next could not parse TypeScript's `--showConfig`; controller re-run pending. |
| `pnpm build` | Local Turbopack is sandbox-blocked while binding a local port during CSS evaluation; controller/Vercel re-run pending. |
| `pnpm test:e2e tests/e2e/features/task-flows.spec.ts` | Browser contract retained; run only with an already-installed compatible Playwright headless shell and test Auth.js values. No download attempted. |

## Deployment and browser handoff

1. Configure Vercel PostgreSQL, Auth.js/GitHub OAuth, QStash/push values, and production-only secrets. Register the exact production callback, choose a stable Preview callback domain or Auth.js redirect proxy, then deploy and run authenticated smoke tests. Do not seed automatically during deployment.
2. Configure an already-installed Playwright headless-shell-compatible browser plus test Auth.js values if automated browser execution is required. No browser was downloaded during implementation.

The verification table intentionally keeps controller re-runs pending: they need a disposable database and a build environment without the local sandbox restrictions recorded above. Those environment gates do not change the implemented route or form availability.
