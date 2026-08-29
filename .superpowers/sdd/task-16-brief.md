# Task 16 — Governor feature screens, secure actions, weekly review, and mobile control-room UI

Base commit: `2caafbb` (accepted Tasks 01–13 and Task 15 PWA shell). Task 14 bank files are isolated and will be integrated by the controller.

Work only in `/home/thiva/Apps/governor/.worktrees/task16-ui` on `feat/task16-ui`.

## Outcome

Deliver the complete authenticated MVP presentation/integration layer. On an iPhone, the financial position must be understandable in under ten seconds. The app must feel like a calm, dense financial control room—not accounting software, a card-template demo, or a gamified/shaming product.

## Required routes

- `/dashboard` — safe-to-spend hero, Exit Fund, money avoided, priority category budgets, 7/30-day upcoming totals, factual warning/intervention, fast impulse action.
- `/transactions` — real transaction history, manual add entry, transfer/income/expense choice, CSV import entry point and useful empty/error states.
- `/budgets` — budget pace/progress, remaining or exceeded amount, Food Delivery priority, threshold/intervention facts.
- `/impulse` — item/price/reason/classification form, active cooldown state, decision controls, analytics.
- `/goals` — protected Exit Fund, milestone progress, explicit manual milestone confirmation and protected-balance visibility behavior.
- `/payday` — salary received/allocation proposal/explicit confirmation flow; never initiate a bank payment.
- `/recurring` — upcoming obligations, essential/important/optional priority, next 7/30 totals, create/update form.
- `/checkin` — once-daily factual summary, YES/NO plan question, conditional reason capture.
- `/weekly-review` — exact weekly totals and exactly three deterministic data-backed insights; no generic quote.
- `/accounts` — Commercial/HNB-style account list, protected/spending semantics, manual provider status, create/update form without full account credentials.
- `/settings` — edit all seeded financial defaults, safety/emergency reserve, savings visibility, notification preferences, and cooldown thresholds. No default may be hard-coded into financial math.
- `/add` — mobile action sheet/page for Expense, Income, Impulse Purchase, Transfer.
- `/` — authenticated, useful entry that sends the owner to the dashboard (preserve Auth.js behavior).
- `/more` — compact navigation to secondary screens and install/help surface.

Use the existing five-item bottom navigation exactly: Home, Transactions, Add, Goals, More. Active state must be path-aware, Add prominent, all targets real, safe-area aware, and each target at least 44px.

## Data and trust boundaries

- Every page must use an actual server data path backed by Prisma repositories/services or an explicit typed empty state; do not ship invented client-only balances or display seed literals as live data.
- Reuse the accepted deterministic domain/application services. Add thin query/view-model services as needed under `src/lib/dashboard`, `src/lib/*`, and presentation components under `src/components/`.
- Treat every Server Action like a public endpoint: call the centralized authenticated-owner policy before reads/writes, validate `FormData` server-side with existing schemas or Zod, ignore caller-supplied owner IDs, use expected version/CAS where the model supports it, create the accepted audit/outbox descriptors, then `revalidatePath`.
- Financial writes are online-only. No optimistic balance changes, local persistence, service-worker queue, payment initiation, or bank transfer execution.
- Serialize Prisma Decimal values to exact strings before client boundaries. Format LKR via a centralized formatter and dates in `Asia/Colombo`; store/compare canonical values as already specified.
- Authenticated financial pages are dynamic/no-store. Do not leak DB/auth errors, tokens, full account numbers, or financial payloads into browser logs.
- Forms need idempotency keys where retry can create a duplicate. Reject invalid amounts, dates, categories, ownership, and stale versions factually.
- Do not weaken existing business services to make the UI easier. If a complete mutation cannot safely reuse an accepted service, present a truthful read-only/disabled state with a precise explanation and document the residual gap rather than bypassing invariants.

## Weekly review contract

- Implement a pure deterministic weekly-review builder plus a server query service.
- Inputs are trusted normalized weekly totals/budget pace/check-in/impulse facts; output contains income, spent, saved, category totals, impulse avoided, adherence percentage, and exactly three insight strings.
- Rank material, supported findings deterministically; handle empty/tied data; facts use exact money and pace values. Never infer a behavioral pattern from insufficient history and never use shame/motivational filler.

## UI system

- Mobile-first at 320–430px, useful at 768/1024/1440. Preserve a focused max-width on phones but allow purposeful two-column desktop composition where it improves scanning.
- Use semantic navy/ink surfaces, calm cyan/green for protected/healthy information, amber/red only for factual attention/intervention. Avoid purple, excessive gradients, excessive rounding/shadows, stock equal-card grids, oversized whitespace, and arbitrary styling.
- Strong number hierarchy with tabular numerals; compact labels; accessible native controls; visible focus; logical headings; contrast AA; no color-only states; reduced-motion support.
- Protected money is clearly labeled and separated. When hidden, do not send/render its amount in the dashboard view model.
- Food Delivery receives stronger visual priority. Safe-to-spend must never be described as bank balance.
- Every route needs loading, empty, validation, success/conflict, and error behavior appropriate to its data path. Copy is calm and factual.
- Components should be composable and focused; split files that grow beyond roughly 200 lines. Prefer Server Components; add client components only for real interaction.

## TDD scope

Commit tests-only RED first. At minimum add/extend:

- `tests/components/dashboard.test.tsx`
- `tests/components/budgets.test.tsx`
- `tests/components/weekly-review.test.tsx`
- `tests/components/navigation/bottom-nav.test.tsx`
- `tests/components/add-sheet.test.tsx`
- `tests/unit/app/checkin/weekly-review.test.ts`
- route/server-action authorization and validation tests where the existing harness supports them
- `tests/e2e/features/task-flows.spec.ts` as a browser contract only; do not download a browser

Prove:

- safe-to-spend is labeled as derived availability and shows negative values factually;
- protected savings hiding removes the value from the dashboard rendering boundary;
- exactly three deterministic weekly insights across normal/empty/tie cases;
- Food Delivery priority and overspend factual copy;
- real route targets and keyboard-accessible Add flow;
- settings fields cover every supplied default/threshold without business-logic constants;
- actions fail closed without authenticated ownership and reject malformed/stale input;
- no card-only placeholder implementations for check-in/review.

## Documentation and deployment handoff

- Replace placeholder README content with setup, architecture, security boundaries, local PostgreSQL workflow, seed/test commands, iPhone `Share → Add to Home Screen`, notification limitations, and current MVP limits.
- Add/update `VERCEL.md`, `.env.example`, and `vercel.json` only as required. Document actual Vercel env variables, Prisma migration/seed deployment flow, Auth.js GitHub callback, QStash/web-push placeholders, and cron behavior without putting secrets in the repo.
- Preserve Task 15 service-worker security headers.
- Add a requirement-to-test traceability document if one does not exist.

## Process and gates

1. Follow `karpathy-guidelines`, `rtk-tdd`, frontend UI engineering guidance, and current Next.js 16 App Router docs. Use RTK for supported shell commands.
2. Inspect and reuse the existing domain/service interfaces before adding code. Do not redesign accepted financial logic.
3. Commit RED tests first with preserved failure evidence, then minimal GREEN in coherent commits, then documentation/report.
4. Run focused tests continuously. Before handoff run full unit/component suites, typecheck, lint, Prisma validate, and production webpack build. Run live PostgreSQL integration only if the environment is available and remove only the disposable test database/container afterward.
5. Do not download Playwright or any browser. Leave E2E execution to the controller unless a compatible browser is already installed.
6. Force-add `.superpowers/sdd/task-16-report.md` with RED/GREEN evidence, route/data-path matrix, docs basis, gates, residual risks, and commit IDs.
7. Stage only Task 16 files. Do not merge or push.
8. Exact author and committer for every commit: `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

## Current Next.js 16 basis

- A Server Action used with `useActionState` receives prior state before `FormData`.
- Server Actions require the same authentication/authorization treatment as public endpoints.
- Call `revalidatePath` after a successful mutation; `redirect` from a Server Action provides client navigation or a 303 response for progressively enhanced no-JavaScript form submission.
- Keep server/client boundaries explicit and send only serialized view models to client components.
