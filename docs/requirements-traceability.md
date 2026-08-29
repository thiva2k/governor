# Governor requirement traceability

This is the executable traceability index for the MVP design. A test ID is a
stable label for the named test below; its source path and test title are the
authoritative locator. `Partial` identifies the precise boundary of the
evidence (for example, a seed-value assertion); it does not change the
availability of the associated route, form, or adapter.

## Gate key

| Gate | Command | What it proves |
| --- | --- | --- |
| G-UNIT | `pnpm test:unit` | Deterministic domain, application, policy, and query behaviour. |
| G-COMP | `pnpm test:components` | Rendered component and accessibility contracts. |
| G-INT | `pnpm test:integration` | Schema, persistence-descriptor, and integration contracts; requires its configured disposable database when applicable. |
| G-E2E | `pnpm test:e2e tests/e2e/features/task-flows.spec.ts` | Browser route-flow contract; run only with an already-installed compatible browser. |
| G-STATIC | `pnpm lint && pnpm typecheck` | Lint and strict TypeScript checks. |
| G-PRISMA | `pnpm exec prisma validate && pnpm exec prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` | Prisma schema and migration shape. |
| G-BUILD | `pnpm exec next build --webpack` | Production Webpack build. |

## Editable seed defaults

| Requirement | Test ID and source | Task | Gate | Coverage |
| --- | --- | --- | --- | --- |
| DEF-001 — monthly income starts at LKR 80,000.00 and is a persisted setting, not financial-math literal. | TST-SEED-DEFAULTS — `tests/integration/schema-smoke.test.ts` / `configures idempotent TypeScript seed data for editable defaults and samples`; TST-SETTINGS-IDEMPOTENCY — `tests/integration/settings/settings-idempotency.test.ts` / exact retry and changed-key reuse | T03, T16 | G-INT, G-PRISMA | Covered for editable persisted value and versioned settings writes; live DB execution requires a disposable configured PostgreSQL URL. |
| DEF-002 — Commercial Bank spending account is the seeded spending account. | TST-SEED-DEFAULTS — `tests/integration/schema-smoke.test.ts` / `configures idempotent TypeScript seed data for editable defaults and samples` | T03, T16 | G-INT, G-PRISMA | Partial: seed/configuration trace. |
| DEF-003 — HNB protected savings/Exit Fund is the seeded protected account and may be hidden. | TST-PROTECTED-VISIBILITY — `tests/unit/app/settings/protected-savings-action.test.ts` / both cases; TST-DASHBOARD-HIDDEN — `tests/components/dashboard.test.tsx` / `labels negative safe-to-spend...` | T03, T08, T16 | G-UNIT, G-COMP | Covered for protected visibility; account-name seed is covered by TST-SEED-DEFAULTS. |
| DEF-004 — Transport limit is LKR 18,000.00. | TST-SEED-DEFAULTS — `tests/integration/schema-smoke.test.ts` / `configures idempotent TypeScript seed data...` | T03, T09, T16 | G-INT, G-PRISMA | Partial: seed/configuration trace. |
| DEF-005 — Food Delivery limit is LKR 10,000.00 and is the priority category. | TST-BUDGET-FOOD — `tests/components/budgets.test.tsx` / `gives Food Delivery priority...`; TST-SEED-DEFAULTS | T03, T09, T16 | G-COMP, G-INT | Covered for priority/overage display; seed value has schema-smoke coverage. |
| DEF-006 — Internet limit is LKR 2,500.00. | TST-SEED-DEFAULTS — `tests/integration/schema-smoke.test.ts` / `configures idempotent TypeScript seed data...` | T03, T09, T16 | G-INT, G-PRISMA | Partial: seed/configuration trace. |
| DEF-007 — Phone limit is LKR 2,500.00. | TST-SEED-DEFAULTS — `tests/integration/schema-smoke.test.ts` / `configures idempotent TypeScript seed data...` | T03, T09, T16 | G-INT, G-PRISMA | Partial: seed/configuration trace. |
| DEF-008 — ChatGPT limit is LKR 7,000.00. | TST-SEED-DEFAULTS; TST-MERCHANT-ORDER — `tests/unit/app/transactions/merchant-rule.test.ts` / `applies exact, contains, and regex rules...` | T03, T10, T16 | G-UNIT, G-INT | Partial: seed/configuration trace plus deterministic merchant-rule behaviour. |
| DEF-009 — Uber One limit is LKR 599.00. | TST-SEED-DEFAULTS; TST-MERCHANT-FALLBACK — `tests/unit/app/transactions/merchant-rule.test.ts` / `uses deterministic owner-scoped fallback...` | T03, T10, T16 | G-UNIT, G-INT | Partial: seed/configuration trace. |
| DEF-010 — Food/aunt limit is LKR 10,000.00. | TST-SEED-DEFAULTS | T03, T09, T16 | G-INT, G-PRISMA | Partial: seed/configuration trace. |
| DEF-011 — Exit Fund target is LKR 20,000.00. | TST-SEED-DEFAULTS; TST-GOAL-MILESTONES — `tests/unit/app/savings-goals/savings-goal-state-machine.test.ts` / `uses caller-supplied editable ordered milestones...` | T03, T08, T16 | G-UNIT, G-INT | Covered for persisted seed target and caller-supplied ordered milestones. |
| DEF-012 — Koko final is a one-off LKR 2,700.00 obligation and disabled after the final payment. | TST-SEED-DEFAULTS; TST-RECURRING-LIFECYCLE — `tests/unit/app/recurring/recurring.test.ts` / `generates real local month-end dates...` | T03, T09, T16 | G-UNIT, G-INT | Partial: seed/configuration trace plus disabled-recurring lifecycle. |
| DEF-013 — Aunt obligation is LKR 5,000.00. | TST-SEED-DEFAULTS; TST-SAFE-ENCUMBRANCES — `tests/unit/app/safe-to-spend.test.ts` / `derives the exact baseline...` | T03, T07, T09 | G-UNIT, G-INT | Partial: seed/configuration trace plus recurring encumbrance rule. |
| DEF-014a — first Exit Fund milestone is LKR 100,000.00. | TST-SEED-DEFAULTS; TST-GOAL-MILESTONES | T03, T08, T16 | G-UNIT, G-INT | Covered for ordered, caller-supplied milestones. |
| DEF-014b — second Exit Fund milestone is LKR 250,000.00. | TST-SEED-DEFAULTS; TST-GOAL-MILESTONES | T03, T08, T16 | G-UNIT, G-INT | Covered for ordered, caller-supplied milestones. |
| DEF-014c — third Exit Fund milestone is LKR 500,000.00 and requires manual confirmation to unlock. | TST-GOAL-MANUAL-UNLOCK — `tests/unit/app/savings-goals/savings-goal-state-machine.test.ts` / `manually unlocks the reviewed milestone...` | T03, T08, T16 | G-UNIT, G-INT | Covered. |
| DEF-015a — below LKR 2,000 impulse cooldown is 30 minutes. | TST-IMPULSE-TIERS — `tests/unit/app/impulse/impulse-state-machine.test.ts` / `maps configured amount tiers...`; TST-IMPULSE-POLICY — `tests/integration/impulse/impulse-route.test.ts` / `parses the canonical editable seed policy...` | T03, T12, T16 | G-UNIT, G-INT | Covered. |
| DEF-015b — LKR 2,000–5,000 impulse cooldown is 2 hours. | TST-IMPULSE-TIERS; TST-IMPULSE-POLICY | T03, T12, T16 | G-UNIT, G-INT | Covered. |
| DEF-015c — LKR 5,000–15,000 impulse cooldown is 24 hours. | TST-IMPULSE-TIERS; TST-IMPULSE-POLICY | T03, T12, T16 | G-UNIT, G-INT | Covered. |
| DEF-015d — above LKR 15,000 impulse cooldown is 72 hours. | TST-IMPULSE-TIERS; TST-IMPULSE-POLICY | T03, T12, T16 | G-UNIT, G-INT | Covered. |
| DEF-015e — cooldown tiers are editable persisted policy, rather than code-only thresholds. | TST-IMPULSE-POLICY — `tests/integration/impulse/impulse-route.test.ts` / `parses the canonical editable seed policy...`; TST-SETTINGS-IDEMPOTENCY | T03, T12, T16 | G-INT | Covered for canonical policy parsing and versioned full-settings persistence; live DB execution requires a disposable configured PostgreSQL URL. |
| DEF-016 — sample facts include Uber LKR 16,811.02, Uber Eats LKR 29,248.10, Internet, Phone, Uber One, and Koko; Uber Eats is discretionary pressure. | TST-SEED-DEFAULTS; TST-MERCHANT-FALLBACK | T03, T10, T16 | G-UNIT, G-INT | Covered for sample values/rule ordering. |
| DEF-017 — currency LKR, Asia/Colombo timezone, zero safety buffer, zero emergency threshold, emergency OFF, and hidden protected savings are persisted schema defaults. | TST-SCHEMA-MONEY-TIME — `tests/integration/schema-smoke.test.ts` / `keeps decimal money and local dates distinct...`; TST-EMERGENCY-THRESHOLD — `tests/unit/app/emergency/policy.test.ts` / `applies exact threshold semantics...`; TST-SETTINGS-IDEMPOTENCY | T03, T07, T12, T16 | G-UNIT, G-INT, G-PRISMA | Covered for schema/policy values and versioned settings mutation; live DB execution requires a disposable configured PostgreSQL URL. |

## MVP deliverables

| Requirement | Test ID and source | Task | Gate | Coverage |
| --- | --- | --- | --- | --- |
| DEL-001 — authenticated, deployable private app. | TST-AUTH-CALLBACK — `tests/unit/auth/auth-route.test.ts` / `GitHub OAuth callback authorization`; TST-AUTH-PROXY — `tests/unit/auth/proxy.test.ts` / `requires authentication...` | T04, T05, T16 | G-UNIT, G-STATIC, G-BUILD | Build is an environment gate; deployment smoke is controller-owned. |
| DEL-002 — PostgreSQL schema and forward migrations. | TST-SCHEMA-CORE — `tests/integration/schema-smoke.test.ts` / `models every core table...` | T03 | G-INT, G-PRISMA | Covered. |
| DEL-003 — idempotent seed script. | TST-SEED-DEFAULTS | T03 | G-INT, G-PRISMA | Covered. |
| DEL-004 — responsive dashboard/mobile control room. | TST-DASHBOARD-HIDDEN; TST-DASHBOARD-ALLOCATIONS — `tests/unit/dashboard/dashboard-service.test.ts` / `subtracts confirmed reserved payday allocations...`; TST-DASHBOARD-INTERVENTION — same file / `chooses the greatest budget overage...` | T07, T16 | G-UNIT, G-COMP, G-E2E | Covered by DTO and component contracts; visual device review remains manual. |
| DEL-005 — notification scheduling/outbox. | TST-NOTIFICATION-OUTBOX — `tests/unit/notifications/notification-outbox.test.ts` / `creates deterministic schema-executable notification...`; TST-NOTIFICATION-PERSISTENCE — `tests/integration/notifications/notification-persistence.test.ts` / `enforces routine uniqueness...` | T13 | G-UNIT, G-INT | Covered; external QStash transport configuration is deployment work. |
| DEL-006 — deterministic budgeting engine. | TST-BUDGET-STATE — `tests/unit/app/budget/budget-state-machine.test.ts` / `emits deterministic threshold descriptors...`; TST-BUDGET-FOOD; TST-DASHBOARD-INTERVENTION | T07, T09, T16 | G-UNIT, G-COMP | Covered. |
| DEL-007 — impulse workflow and analytics. | TST-IMPULSE-STATE — `tests/unit/app/impulse/impulse-state-machine.test.ts` / `enforces complete deterministic...`; TST-IMPULSE-ANALYTICS — `tests/unit/app/impulse/impulse-analytics.test.ts` / `counts terminal outcomes...` | T12, T16 | G-UNIT, G-INT | Covered. |
| DEL-008 — CSV import preview, commit, dedupe, and conflict lifecycle. | TST-IMPORT-PARSER — `tests/unit/app/import/import-parser.test.ts` / `maps en-LK dates...`; TST-IMPORT-LIFECYCLE — `tests/integration/import/import-lifecycle.test.ts` / `persists same-batch and cross-batch collisions...`; TST-IMPORT-WORKFLOW-CONCURRENCY — same file / `persists both concurrent same-fingerprint previews...`; TST-IMPORT-RESOLUTION — same file / `executes replace and metadata-merge conflict descriptors...` | T11, T16 | G-UNIT, G-INT | Covered; live DB execution requires a disposable configured PostgreSQL URL. |
| DEL-009 — PWA manifest, service worker, icons, and iPhone install guidance. | TST-SW-REGISTRATION — `tests/components/pwa/service-worker.test.tsx`; TST-PWA-INSTALL — `tests/components/pwa/install-banner.test.tsx`; TST-PWA-SHELL — `tests/e2e/pwa/pwa-shell.spec.ts` | T15, T16 | G-COMP, G-E2E, G-BUILD | Browser execution is controller-owned when no compatible installed browser exists. |
| DEL-010 — unit financial calculations. | TST-MONEY — `tests/unit/domain/money.test.ts`; TST-LEDGER — `tests/unit/domain/ledger.test.ts`; TST-SAFE-ENCUMBRANCES | T02, T06, T07 | G-UNIT | Covered. |
| DEL-011 — database integration/transaction integrity. | TST-TRANSACTION-REVERSAL — `tests/unit/app/transactions/transaction-service.test.ts` / `creates a deterministic linked reversal...`; TST-RECURRING-DESCRIPTOR — `tests/integration/recurring-budget.test.ts` | T03, T06, T09 | G-UNIT, G-INT, G-PRISMA | Database execution requires a disposable configured PostgreSQL URL. |
| DEL-012 — component screens and Playwright critical-flow contract. | TST-NAV-ROUTES — `tests/components/navigation/bottom-nav.test.tsx`; TST-ADD-ROUTES — `tests/components/add-sheet.test.tsx`; TST-FEATURE-FLOWS — `tests/e2e/features/task-flows.spec.ts` | T16 | G-COMP, G-E2E | E2E browser gate is controller-owned. |
| DEL-013 — lint, strict typing, Prisma validation, and build. | TST-DISCOVERY — `tests/unit/discovery.test.ts`; static commands in gate key | T01, T03, T16 | G-STATIC, G-PRISMA, G-BUILD | Covered by command gates. |
| DEL-014 — no overlap or double subtraction. | TST-SAFE-DEDUPE — `tests/unit/app/safe-to-spend.test.ts` / `deduplicates identical recurring and reservation sources...`; TST-DASHBOARD-ALLOCATIONS | T07, T08, T16 | G-UNIT | Covered. |
| DEL-015 — stale notification rejection. | TST-NOTIFICATION-STALE — `tests/unit/notifications/notification-outbox.test.ts` / `parses persisted enums and makes terminal stale callbacks...` | T13 | G-UNIT, G-INT | Covered. |

## Financial correctness, security, PWA, and notification controls

| Requirement | Test ID and source | Task | Gate | Coverage |
| --- | --- | --- | --- | --- |
| FIN-001 — all money is decimal, two-decimal strings at the client boundary, and no floating-point arithmetic decides money. | TST-MONEY; TST-IMPORT-PARSER | T02, T11, T16 | G-UNIT | Covered. |
| FIN-002 — cleared spending balance uses only active cleared spending postings; negative safe-to-spend stays negative. | TST-SAFE-CLEARED — `tests/unit/app/safe-to-spend.test.ts` / `derives the exact baseline...`; TST-SAFE-NEGATIVE — same file / `preserves negative safe-to-spend...`; TST-DASHBOARD-HIDDEN | T07, T16 | G-UNIT, G-COMP | Covered. |
| FIN-003 — pending postings remain visible but cannot change safe-to-spend or budget usage until cleared. | TST-SAFE-PENDING — `tests/unit/app/safe-to-spend.test.ts` / `keeps pending spending postings visible...`; TST-LEDGER-TRANSFER-PENDING — `tests/unit/domain/ledger.test.ts` / `makes transfers deterministically neutral...` | T06, T07 | G-UNIT | Covered. |
| FIN-004 — transfers are neither income nor expense KPI, but their cleared spending-account leg changes actual availability. | TST-SAFE-TRANSFER — `tests/unit/app/safe-to-spend.test.ts` / `includes a cleared transfer posting...`; TST-LEDGER-TRANSFER-PENDING | T06, T07 | G-UNIT | Covered. |
| FIN-005 — confirmed/reserved payday allocations deduct exactly once until cleared representation; proposed, consumed, and represented allocations do not. | TST-PAYDAY-RESERVATION — `tests/unit/app/payday/payday-state-machine.test.ts` / `makes only confirmed reserved allocations...`; TST-SAFE-ENCUMBRANCE-EXCLUSIONS — `tests/unit/app/safe-to-spend.test.ts` / `excludes optional or terminal obligations...`; TST-DASHBOARD-ALLOCATIONS | T07, T08, T16 | G-UNIT | Covered. |
| FIN-006 — recurring essential/important residuals due through payday are encumbered once; optional/terminal/later rows are excluded. | TST-SAFE-RECURRENCE — `tests/unit/app/safe-to-spend.test.ts` / `includes every unpaid nonterminal recurring state...`; TST-RECURRING-LIFECYCLE | T07, T09 | G-UNIT | Covered. |
| FIN-007 — reversals are immutable compensating postings and restore balance with correct sign. | TST-LEDGER-REVERSAL — `tests/unit/domain/ledger.test.ts` / `creates deterministic inverse append-only postings...`; TST-TRANSACTION-REVERSAL | T06 | G-UNIT | Covered. |
| FIN-008 — dashboard intervention ranks money numerically (including LKR 9.00 versus LKR 10.00) and breaks ties by category name. | TST-DASHBOARD-INTERVENTION | T16 | G-UNIT | Covered. |
| SEC-001 — authentication authorizes immutable GitHub numeric account identity, never a username. | TST-AUTH-CALLBACK; TST-AUTH-IDENTITY — `tests/unit/auth/auth-route.test.ts` / `allowed GitHub identity configuration` | T04 | G-UNIT, G-INT | Covered. |
| SEC-002 — financial paths and actions fail closed before data access; caller owner IDs cannot select data. | TST-ACTION-AUTH — `tests/unit/app/actions-authorize.test.ts` / all cases; TST-PROTECTED-VISIBILITY | T05, T16 | G-UNIT | Covered. |
| SEC-003 — financial writes use idempotency, CAS, audit, and outbox descriptors. | TST-TRANSACTION-IDEMPOTENCY — `tests/unit/app/transactions/transaction-service.test.ts` / `preserves the creation idempotency key...`; TST-PAYDAY-CONFIRM — `tests/unit/app/payday/payday-state-machine.test.ts` / `builds a declarative owner-scoped atomic confirmation plan...`; TST-IMPORT-RESOLUTION; TST-SETTINGS-IDEMPOTENCY | T05, T06, T08, T13, T16 | G-UNIT, G-INT | Covered for service and import/settings persistence contracts; live DB execution requires a disposable configured PostgreSQL URL. |
| SEC-004 — authenticated financial responses and protected values are not cached or leaked through the PWA surface. | TST-SW-POLICY — `tests/unit/pwa/service-worker-policy.test.ts`; TST-DASHBOARD-HIDDEN | T15, T16 | G-UNIT, G-COMP, G-BUILD | Covered for worker and rendering boundary. |
| PWA-001 — service worker registration, install guidance, five-item navigation, 44px-relevant real destinations, and Add keyboard flow. | TST-SW-REGISTRATION; TST-PWA-INSTALL; TST-NAV-ROUTES; TST-ADD-ROUTES | T15, T16 | G-COMP, G-E2E | Covered. |
| NOTIF-001 — notification intents have validated factual payloads, state/version transitions, retry/dead-letter, and stale rejection. | TST-NOTIFICATION-OUTBOX; TST-NOTIFICATION-STALE | T13 | G-UNIT, G-INT | Covered. |
| NOTIF-002 — browser push requires safe subscription validation and denied/unsupported push uses factual in-app fallback. | TST-PUSH-SUBSCRIPTION — `tests/unit/notifications/push-subscription.test.ts`; TST-INAPP-FALLBACK — `tests/unit/notifications/inapp-fallback.test.ts` | T13 | G-UNIT | Covered. |

## Task16 route and presentation contract

| Requirement | Test ID and source | Task | Gate | Coverage |
| --- | --- | --- | --- | --- |
| UI-001 — `/dashboard`, `/transactions`, `/budgets`, `/impulse`, `/goals`, `/payday`, `/recurring`, `/checkin`, `/weekly-review`, `/accounts`, `/settings`, `/add`, `/more`, and `/` resolve to actual presentation paths. | TST-FEATURE-FLOWS; TST-NAV-ROUTES; TST-ADD-ROUTES | T16 | G-COMP, G-E2E, G-BUILD | Browser execution remains controller-owned. |
| UI-002 — dashboard labels safe-to-spend as derived availability, not bank balance, and removes hidden protected amount at the rendering boundary. | TST-DASHBOARD-HIDDEN; TST-DASHBOARD-ALLOCATIONS | T16 | G-UNIT, G-COMP | Covered. |
| UI-003 — Food Delivery is visually prioritized and overspending uses factual copy. | TST-BUDGET-FOOD | T16 | G-COMP | Covered. |
| UI-004 — weekly review produces exact totals and exactly three deterministic, fact-backed insights for normal, empty, and tied data. | TST-WEEKLY-REVIEW — `tests/unit/app/checkin/weekly-review.test.ts` / both cases; TST-WEEKLY-REVIEW-VIEW — `tests/components/weekly-review.test.tsx` | T16 | G-UNIT, G-COMP | Covered. |
| UI-005 — daily check-in requires a factual conditional reason and prevents duplicate/untrusted schedule submissions. | TST-DAILY-CHECKIN — `tests/unit/app/checkin/daily-checkin.test.ts` / all cases | T12, T16 | G-UNIT | Covered at service contract. |
| UI-006 — settings shows persisted defaults and supports versioned, idempotent visibility/full-settings writes. | TST-PROTECTED-VISIBILITY; TST-SETTINGS-IDEMPOTENCY — `tests/integration/settings/settings-idempotency.test.ts` / exact retry and changed-key reuse; TST-DASHBOARD-HIDDEN | T16 | G-UNIT, G-INT, G-COMP | Covered; live DB execution requires a disposable configured PostgreSQL URL. |
| UI-007 — transaction entry defaults the local date in Asia/Colombo without a server/client hydration drift. | TST-TRANSACTION-COLOMBO-DATE — `tests/components/transactions/transaction-entry-form.test.tsx` / Asia/Colombo local calendar date | T16 | G-COMP | Covered. |
