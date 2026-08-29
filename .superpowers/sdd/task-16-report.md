# Task 16 report — feature screens and mobile control room

## Commits and TDD evidence

- RED tests only: `f8d3d8e test(task16): define feature screen contracts`.
- GREEN/control-room implementation: `5a08f10 feat(task16): add financial control room routes`.

The initial RED command was attempted before dependencies were available in this worktree and failed before discovery with `vitest: command not found`. After the controller linked the existing offline pnpm cache (594 reused, zero downloaded), the exact component command exercised the contracts and exposed the incomplete active navigation/Add/weekly markup. The subsequent focused component and unit suites pass. No browser was downloaded.

## Route and data-path matrix

| Route | Authenticated server data path | Presentation/action status |
| --- | --- | --- |
| `/` | Auth proxy, then App Router redirect | Sends the owner to `/dashboard`. |
| `/dashboard` | `getDashboardViewModel` + Prisma owner filter | Safe-to-spend, budgets, upcoming totals, avoided money, and protected-savings omission. |
| `/transactions` | `getTransactionPageData` | Real transaction history, account/category/import state; manual/CSV writes clearly disabled pending configured adapters. |
| `/budgets` | `getBudgetPageData` | Monthly cleared-spending pace; Food Delivery priority and factual overage. |
| `/impulse` | `getImpulsePageData` | Actual cooldown history; create/decision write disabled rather than bypassing the accepted state machine. |
| `/goals` | `getGoalPageData` | Exit Fund/milestone visibility; confirmation disabled pending CAS persistence adapter. |
| `/payday` | `getPaydayPageData` | Salary cycles/allocation proposal state; never a payment initiator. |
| `/recurring` | `getRecurringPageData` | Owner-scoped obligations and exact 7/30 totals; mutation disabled pending configured versioned adapter. |
| `/checkin` | `getCheckinPageData` | One-per-day read state and conditional reason UI; write disabled because no persisted routine schedule exists. |
| `/weekly-review` | `getWeeklyReviewViewModel` | Exact owner-scoped totals and exactly three deterministic insights. |
| `/accounts` | `getAccountsPageData` | Commercial/HNB-style semantics and manual provider state; no credentials displayed/collected. |
| `/settings` | `createSettingsService` | Persisted defaults; protected-savings visibility uses authenticated, validated, audited/outboxed CAS action. |
| `/add` | Static real route | Native links to Expense, Income, Impulse Purchase, and Transfer paths. |
| `/more` | Static real route | Compact links to every secondary financial surface and install/help guidance. |

All financial route pages declare `dynamic = "force-dynamic"` and use centralized owner policy before reading data. DTOs serialize Prisma decimals with `toFixed(2)` before components receive them. `DashboardViewModel` has no protected `currentAmount` member when visibility is hidden.

## Security and trust boundaries

- The enabled visibility action treats `FormData` as untrusted: it authenticates first, ignores any owner field, validates visibility/version/idempotency key, invokes the accepted visibility command, applies a scoped CAS update, writes `AuditLog` and `OutboxEvent`, then revalidates `/dashboard` and `/settings`.
- No balance uses client state, local persistence, optimistic mutation, or service-worker queue.
- Account credentials, full account numbers, DB errors, and OAuth tokens are not rendered or logged by these projections.
- Unsupported writes are intentionally disabled with route-local factual explanations. This is safer than presenting a non-persistent form or bypassing accepted domain invariants.

## Documentation basis

- Current Next.js documentation queried through Context7: official `/vercel/next.js/v16.2.9` guidance for Server Action endpoint authorization, `revalidatePath`, redirect semantics, dynamic no-store data fetching, and serializable Server/Client component props.
- Product/design basis: `docs/superpowers/specs/2026-08-28-governor-mvp-design.md` §§1–2, 11–14, 16 and Task 16 plan section.
- Deployment, iPhone installation, environment, notification placeholders, and Vercel/Prisma workflow are in `README.md` and `VERCEL.md`.

## Verification

| Gate | Result |
| --- | --- |
| `pnpm lint` | Pass; generated Prisma output is intentionally ignored by lint after generation. |
| `pnpm typecheck` | Pass, no diagnostics. |
| `pnpm test:unit` | Pass: 30 files, 174 tests. |
| `pnpm test:components` | Pass: 7 files, 8 tests. |
| `pnpm exec prisma validate` | Pass. |
| `pnpm exec prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` | Pass. Prisma 7 removed the plan&apos;s older `--to-schema-datamodel` spelling. |
| `pnpm exec prisma migrate status` | Environment-blocked: no `DATABASE_URL`/Prisma datasource URL is configured. |
| `pnpm exec next build --webpack` | Pass: compiled, typechecked, generated static pages, and collected traces. |
| `pnpm build` | Reviewer-sandbox evidence only: Turbopack hit its local IPC restriction while evaluating CSS (`Operation not permitted` binding a local port). A follow-up `pnpm exec next build --webpack` also stopped before compilation because Next could not parse TypeScript's `--showConfig` output. Neither result is controller-gate evidence; the controller must run the exact build gates in a suitable environment. |
| `pnpm test:integration` | Environment-blocked: `AUTH_TEST_DATABASE_URL` is not configured for a disposable PostgreSQL database. |
| `pnpm test:e2e tests/e2e/features/task-flows.spec.ts` | Browser contract retained but not green: installed Chromium lacks Playwright's required `chromium_headless_shell`; Auth.js test env also lacks `AUTH_SECRET`. No download attempted. |

## Residual risks / handoff

1. Configure disposable PostgreSQL and run integration migration/seed gates.
2. Configure `AUTH_SECRET`, OAuth test values, and an already-installed Playwright headless-shell-compatible browser, then let the controller execute the E2E contract.
3. Wire the existing accepted services to versioned Prisma adapters for transactions, budgets, impulse, goals, payday, recurring, accounts, check-in schedule, and full settings forms. Those actions remain visibly disabled; no financial write is silently simulated.
4. Restore/permit the Turbopack local IPC facility if a normal `pnpm build` result is required in this sandbox. The requested Webpack production build succeeds.
