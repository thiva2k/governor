# Task 11 — CSV import lifecycle report

## Scope delivered

- CSV text parsing and explicit column mapping, with en-LK local dates, comma/tab delimiters, decimal/grouping validation, exact `MoneyValue` serialization, raw-row retention, and CSV-export formula sanitization.
- Deterministic SHA-256 provider/fallback deduplication, preview rows, conflict/user-lock descriptors, pending reconciliation, and atomic import commit descriptors.
- Forward-only Prisma lifecycle metadata and lookup indexes, including retry idempotency and persisted conflict decisions.

## Commit trail

1. `4d2cf560d0baf8bb7d7d0bdc1f98de8c1373162d` — `test(import): define CSV lifecycle contract` (RED)
2. `5d96eba85bb6ea87ef441d3f2e1d783f9cee77ae` — `feat(import): implement CSV lifecycle` (GREEN)

Both commits use `thiva2k <178917250+thiva2k@users.noreply.github.com>` as author and committer.

## RED evidence

Command:

```text
rtk pnpm test:unit tests/unit/app/import/import-parser.test.ts tests/unit/app/import/import-lifecycle.test.ts
```

Result: failed as required before production code, with `Cannot find module` errors for `import-parser` and `import-lifecycle`. The initial integration RED also failed on the absent `import-service` module. This was captured before any Task 11 production file was added.

## GREEN and migration evidence

The focused checks passed:

```text
rtk pnpm test:unit tests/unit/app/import/import-parser.test.ts tests/unit/app/import/import-lifecycle.test.ts
# 2 files, 6 tests passed

rtk pnpm exec vitest run --config vitest.integration.config.ts tests/integration/import/import-lifecycle.test.ts
# 1 file, 2 tests passed (without DB); then 3 tests passed with PostgreSQL
```

A disposable PostgreSQL 16 container was used. From a clean database:

```text
prisma migrate deploy
# 20260828_init_governor_mvp and 20260829_add_import_lifecycle applied

prisma migrate status
# Database schema is up to date

prisma db seed  # run twice
# seed command executed both times
```

The database-backed integration assertion verifies that batch retry idempotency is unique while same-batch duplicate fingerprints remain persistable for an explicit conflict/user-lock review.

## Final gates

| Gate | Result |
| --- | --- |
| `pnpm test:unit` | pass — 16 files, 115 tests |
| `pnpm test:integration` with disposable DB variables | pass — 3 files, 10 passed, 1 skipped |
| `pnpm typecheck` | pass |
| `pnpm lint` | pass with 37 pre-existing/generated Prisma warnings and no errors |
| `pnpm exec prisma validate` | pass |
| `next build` | pass (Turbopack default) |
| `next build --webpack` | blocked — Next 16.3.3 cannot parse TypeScript 6 `--showConfig` output; no Task 11 compilation error is reported |
| `git diff --check` | pass before GREEN commit |

## Risks / follow-up

- The import module produces persistence-ready CAS/ledger/audit/outbox descriptors; executing those descriptors belongs in a future authorized DAL integration, which is outside Task 11's permitted production files.
- Webpack verification remains a repository tooling compatibility issue between the pinned Next/TypeScript versions. The normal production build is green.
- No source CSV is persisted; only parser row payloads needed for preview/audit are represented in the schema contract.
