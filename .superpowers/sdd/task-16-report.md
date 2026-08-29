# Task 16 report — feature screens and mobile control room

## Commits and TDD evidence

- RED tests only: `f8d3d8e test(task16): define feature screen contracts`.
- GREEN/control-room implementation: `5a08f10 feat(task16): add financial control room routes`.
- Mutation correction RED/GREEN: `c44cef0` / `e080a0e` for transactions, CSV import, accounts, and full settings; `4b0290d` / `2d884cc` for budgets, impulse, goals, payday, recurring expenses, and check-ins.
- Financial correction RED/GREEN: `53b174c` / `11e72a0` for reserved payday encumbrances and numeric budget-intervention ordering.

The initial RED command was attempted before dependencies were available in this worktree and failed before discovery with `vitest: command not found`. After the controller linked the existing offline pnpm cache (594 reused, zero downloaded), the exact component command exercised the contracts and exposed the incomplete active navigation/Add/weekly markup. The subsequent focused component and unit suites pass. No browser was downloaded.

## Route and data-path matrix

| Route | Authenticated server data path | Presentation/action status |
| --- | --- | --- |
| `/` | Auth proxy, then App Router redirect | Sends the owner to `/dashboard`. |
| `/dashboard` | `getDashboardViewModel` + Prisma owner filter | Safe-to-spend, budgets, upcoming totals, avoided money, and protected-savings omission. |
| `/transactions` | `getTransactionPageData` + transaction/import write services | Real history; owner-scoped Expense/Income/Transfer entry with balanced postings and idempotency; CSV preview/conflict decision/commit through the accepted import lifecycle. |
| `/budgets` | `getBudgetPageData` + workflow mutation service | Monthly cleared-spending pace, Food Delivery priority, factual overage, and versioned budget-limit updates. |
| `/impulse` | `getImpulsePageData` + workflow mutation service | Create with deterministic cooldown; versioned BUY/SKIP/EXTEND decisions and persisted audit/outbox state. |
| `/goals` | `getGoalPageData` + workflow mutation service | Exit Fund/milestone visibility and explicit versioned milestone confirmation. |
| `/payday` | `getPaydayPageData` + workflow mutation service | Salary proposal and explicit allocation confirmation; never initiates a bank payment or transfer. |
| `/recurring` | `getRecurringPageData` + workflow mutation service | Owner-scoped obligations, exact 7/30 totals, versioned expense updates, and occurrence/payment state handling. |
| `/checkin` | `getCheckinPageData` + workflow mutation service | Asia/Colombo one-per-day YES/NO submission with conditional reason capture. |
| `/weekly-review` | `getWeeklyReviewViewModel` | Exact owner-scoped totals and exactly three deterministic insights. |
| `/accounts` | `getAccountsPageData` + account write service | Commercial/HNB-style semantics and owner-scoped create/update CAS; no credentials displayed or collected. |
| `/settings` | `createSettingsService` | Persisted income/buffer/emergency/category/default/cooldown/notification/visibility values with authenticated validation, versions, audit, and outbox. |
| `/add` | Static real route | Native links to Expense, Income, Impulse Purchase, and Transfer paths. |
| `/more` | Static real route | Compact links to every secondary financial surface and install/help guidance. |

All financial route pages declare `dynamic = "force-dynamic"` and use centralized owner policy before reading data. DTOs serialize Prisma decimals with `toFixed(2)` before components receive them. `DashboardViewModel` has no protected `currentAmount` member when visibility is hidden.

## Security and trust boundaries

- Enabled actions treat `FormData` as untrusted: authenticate first, ignore caller owner authority, validate and normalize fields, apply owner/version/idempotency guards, persist atomically with `AuditLog` and `OutboxEvent`, then revalidate affected routes.
- No balance uses client state, local persistence, optimistic mutation, or service-worker queue.
- Account credentials, full account numbers, DB errors, and OAuth tokens are not rendered or logged by these projections.
- Bank payment initiation remains intentionally unavailable; payday confirmation only records Governor allocations and suggestions.

## Documentation basis

- Current Next.js documentation queried through Context7: official `/vercel/next.js/v16.2.9` guidance for Server Action endpoint authorization, `revalidatePath`, redirect semantics, dynamic no-store data fetching, and serializable Server/Client component props.
- Product/design basis: `docs/superpowers/specs/2026-08-28-governor-mvp-design.md` §§1–2, 11–14, 16 and Task 16 plan section.
- Deployment, iPhone installation, environment, notification placeholders, and Vercel/Prisma workflow are in `README.md` and `VERCEL.md`.

## Verification

| Gate | Result |
| --- | --- |
| `pnpm lint` | Pass; generated Prisma output is intentionally ignored by lint after generation. |
| `pnpm typecheck` | Pass, no diagnostics. |
| `pnpm test:unit` | Pass on combined correction head: 36 files, 188 tests. |
| `pnpm test:components` | Pass on combined correction head: 9 files, 10 tests. |
| `pnpm exec prisma validate` | Pass. |
| `pnpm exec prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` | Pass. Prisma 7 removed the plan's older `--to-schema-datamodel` spelling. |
| `pnpm exec prisma migrate deploy` / `migrate status` | Pass against disposable PostgreSQL: all five migrations applied; schema current. |
| `pnpm exec prisma db seed` twice | Pass against disposable PostgreSQL; seed is retry-safe. |
| `pnpm exec next build --webpack` | Controller pass on combined correction head: compiled, typechecked, generated all required dynamic financial routes, and collected traces. |
| `pnpm build` | Reviewer-sandbox evidence only: Turbopack hit its local IPC restriction while evaluating CSS (`Operation not permitted` binding a local port). A follow-up `pnpm exec next build --webpack` also stopped before compilation because Next could not parse TypeScript's `--showConfig` output. Neither result is controller-gate evidence; the controller must run the exact build gates in a suitable environment. |
| `pnpm test:integration` | Pass against disposable PostgreSQL: 7 files, 24 passed, 1 intentionally skipped. |
| `pnpm test:e2e tests/e2e/features/task-flows.spec.ts` | Browser contract retained but not green: installed Chromium lacks Playwright's required `chromium_headless_shell`; Auth.js test env also lacks `AUTH_SECRET`. No download attempted. |

## Residual risks / handoff

1. Complete combined Terra re-review and controller final integrated audit.
2. Configure Vercel PostgreSQL, Auth.js/GitHub OAuth, QStash/push values, and production-only secrets; deploy a preview and run live authenticated smoke tests.
3. Configure an already-installed Playwright headless-shell-compatible browser plus test auth values if automated browser execution is required. No browser was downloaded during implementation.
4. The default Turbopack command remains sandbox-limited by local IPC policy; the required webpack production build succeeds outside that restriction.
