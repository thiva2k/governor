# Task 10 report — Merchant rules and deterministic categorization

## Commits

- RED tests: `5b452491e8a161827de5e90e9cdb515de5755503` — `test(merchant): define categorization and override contract`
- GREEN implementation: `7560cd311e7522beff617e959ca69464f7cc11f8` — `feat(merchant): add deterministic categorization rules`
- Correction RED tests: `eb1e6b0bb3896c01f64d1fd9e6bdac5f7f2d53d2` — `test(merchant): cover reviewer regressions`
- Correction GREEN implementation: `a4a8b5a2b54bd42295e1bd0a303b558192c6096e` — `fix(merchant): close categorization review gaps`

## RED evidence

`rtk pnpm test:unit tests/unit/app/transactions/merchant-rule.test.ts tests/unit/app/transactions/categorization-overrides.test.ts` failed before production code existed. Vitest reported missing modules:

- `src/lib/domain/merchant-rule`
- `src/lib/app/transactions/category-override`

`rtk pnpm test:integration tests/integration/merchant-rules.test.ts` also failed its new seed contract because `Apple` and the other required default rule mappings were absent.

The correction RED run failed as intended: replay rejected a post-CAS retry as stale, manual-review classification was ignored, the regex guard accepted `a*a*a*a*a*a*b`, chronological ordering used lexical timestamps, and the seed data could not be imported/evaluated without executing the seed script.

## GREEN evidence

The final post-refactor verification results were:

| Command | Result |
| --- | --- |
| `rtk pnpm test:unit tests/unit/app/transactions/merchant-rule.test.ts tests/unit/app/transactions/categorization-overrides.test.ts` | pass — 2 files, 8 tests |
| `rtk pnpm test:unit` | pass — 16 files, 117 tests |
| `rtk pnpm exec vitest run --config vitest.integration.config.ts tests/integration/merchant-rules.test.ts` | pass — 1 file, 1 test |
| `rtk pnpm typecheck` | pass — no errors |
| `rtk pnpm lint` | pass — 37 generated-Prisma warnings, no errors |
| `rtk pnpm exec prisma validate` | pass — schema valid |
| `rtk proxy pnpm exec next build --webpack` | pass — production webpack build completed |

The correction-pass final verification results were:

| Command | Result |
| --- | --- |
| `rtk pnpm test:unit tests/unit/app/transactions/merchant-rule.test.ts tests/unit/app/transactions/categorization-overrides.test.ts` | pass — 2 files, 9 tests |
| `rtk pnpm test:unit` | pass — 16 files, 118 tests |
| `rtk pnpm exec vitest run --config vitest.integration.config.ts tests/integration/merchant-rules.test.ts` | pass — 1 file, 1 test |
| `rtk pnpm typecheck` | pass — no errors |
| `rtk pnpm lint` | pass — 37 generated-Prisma warnings, no errors |
| `rtk pnpm exec prisma validate` | pass — schema valid |
| `rtk proxy pnpm exec next build --webpack` | pass — production webpack build completed |

The correction makes the seed array directly importable without executing its database side effect; its test evaluates those exact rule values through `categorizeMerchant`, proving Uber Eats and Uber One beat generic Uber. It also records the trusted persisted override outcome and returns a no-write `REPLAY` before stale-version rejection only for an identical payload and owner. Reused keys with changed payloads or owners are rejected.

The standard `rtk pnpm test:integration tests/integration/merchant-rules.test.ts` command was also run. It reached the new test successfully, but the repository's unrelated `auth-session.test.ts` failed because `AUTH_TEST_DATABASE_URL` is not configured. No disposable PostgreSQL connection was available in this worktree, so the database-backed integration gate could not run.

The default Turbopack build was blocked by the execution environment attempting to bind a port; the documented webpack fallback above passed.

## Residual risks

- A disposable PostgreSQL URL is required to exercise database seed reruns and the full integration suite in this environment.
- Regex safety is deliberately conservative: it accepts only literals, character classes, anchors, alternation, and escaped forms; it rejects unescaped quantifiers, groups, wildcards, lookarounds, backreferences, invalid syntax, and sources over 200 characters.
