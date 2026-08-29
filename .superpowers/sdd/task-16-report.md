# Task 16 report — feature screens and mobile control room

## Commits and TDD evidence

- RED tests only: `f8d3d8e test(task16): define feature screen contracts`.
- GREEN/control-room implementation: `5a08f10 feat(task16): add financial control room routes`.
- Mutation correction RED/GREEN: `c44cef0` / `e080a0e` for transactions, CSV import, accounts, and full settings; `4b0290d` / `2d884cc` for budgets, impulse, goals, payday, recurring expenses, and check-ins.
- Financial correction RED/GREEN: `53b174c` / `11e72a0` for reserved payday encumbrances and numeric budget-intervention ordering.
- Final workflow RED/GREEN: `ce3dcc7` / `0c3e2db` for balanced recurring-payment ledger effects, budget CAS, Colombo recurring-date projection, and the complete payday allocation transition path.
- Final import/settings RED/GREEN: `c30bed0` / `f2b8139` for submitted CSV commit CAS, atomic preview dedupe claims, executed replace/metadata-merge conflict descriptors, settings retry preflight, Colombo transaction dates, and the Prisma-aware Vercel build command.
- Final action-retry RED/GREEN: `51ca120` / `9ca40da` for success-only client idempotency-key rotation and action-layer protected-visibility retry preflight.
- Final Luna correction: `b0d77f0` surfaces bounded factual workflow errors in an accessible alert while retaining the retry key; successful operations still rotate the key.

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
| `/payday` | `getPaydayPageData` + workflow mutation service | Multi-allocation proposal/edit, explicit confirmation, posted allocation and effective/active transitions; never initiates a bank payment or transfer. |
| `/recurring` | `getRecurringPageData` + workflow mutation service | Owner-scoped obligations, Colombo-date 7/30 totals including actionable due/overdue rows, versioned expense updates, and paid/partial occurrence effects recorded as balanced ledger transactions. |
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

| Gate | Final combined controller evidence |
| --- | --- |
| `pnpm lint` | Pass with zero findings after final integration. |
| `pnpm typecheck` | Pass after final integration, no diagnostics. |
| Focused correction suites | Pass across dashboard, workflow, import/settings/date, recurring-payment, payday, budget-CAS, and UI contracts. |
| `pnpm test:unit` | Pass: 38 files, 196 tests. |
| `pnpm test:components` | Pass: 9 files, 14 tests. |
| `pnpm test:integration` | Pass on a fresh disposable PostgreSQL database: 9 files, 29 passed, 1 intentional skip. |
| `pnpm exec prisma validate` / `migrate diff` | Pass. Prisma generation required one approved shared-cache update; generated output remains ignored. |
| `pnpm exec prisma migrate deploy` / `migrate status` / `db seed` twice | Pass on fresh disposable PostgreSQL: all five migrations current and both seed runs successful. The Vercel build command runs only generate/migrate/build; it never seeds. |
| `pnpm exec next build --webpack` | Controller pass after final integration: compiled, typechecked, generated every required financial route, and collected traces. |
| `pnpm build` | Local Turbopack is sandbox-blocked while binding a local port during CSS evaluation; controller/Vercel re-run pending. |
| `pnpm test:e2e tests/e2e/features/task-flows.spec.ts` | Browser contract retained; run only with an already-installed compatible Playwright headless shell and test Auth.js values. No download attempted. |

## Deployment and browser handoff

1. Configure Vercel PostgreSQL, Auth.js/GitHub OAuth, QStash/push values, and production-only secrets. Register the exact production callback, choose a stable Preview callback domain or Auth.js redirect proxy, then deploy and run authenticated smoke tests. Do not seed automatically during deployment.
2. Configure an already-installed Playwright headless-shell-compatible browser plus test Auth.js values if automated browser execution is required. No browser was downloaded during implementation.

The disposable PostgreSQL container and its test-only data were removed after the green controller run. Browser E2E and live Vercel/Auth.js smoke testing remain deployment-environment gates.
