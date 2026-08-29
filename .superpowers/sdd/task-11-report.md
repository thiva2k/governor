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

## Correction — reviewer-blocking import integrity findings

### Commit trail

1. `cdbdf798fa351cbe0c01d74d67f3dc67e7e0b368` — `test(import): cover lifecycle correction regressions` (tests-only RED)
2. `04c55c10d3d89b55b6ec5aa0ac03056a2e70895d` — `fix(import): harden lifecycle persistence` (GREEN)

### Corrected behavior

- Reconciliation now requires an exact primary-key match whenever a pending row has a primary key; fallback is considered only for rows without one. Missing cleared keys fail closed.
- Lifecycle, conflict-decision, and reconciliation commands parse strict Zod schemas before descriptor construction: UUIDs, exact states/decisions, nonnegative integer versions, bounded safe idempotency keys, and offset-aware UTC instants are mandatory.
- Import commits now require two trusted owner-scoped account snapshots. The selected preview account must equal the target account and the counter-account must be distinct; no account ID is derived or fabricated. Each imported transaction is an established `createTransactionWriteCommand` descriptor with a real header idempotency key, transaction CAS, and balanced trusted-account postings.
- `ImportRow` now has a persisted provider-scoped dedupe key. The still-unmerged forward migration adds both same-batch and provider/account/cross-batch unique indexes. Preview remains a trusted-snapshot preflight; the database is the final concurrency guard.

### Correction verification

```text
focused parser/lifecycle unit tests: 8 passed
full unit tests: 117 passed
focused PostgreSQL import integration: 3 passed
full PostgreSQL-backed integrations: 10 passed, 1 skipped
typecheck: pass
lint: no errors (37 generated Prisma warnings)
Prisma validate: pass
normal next build: pass
```

The migration was deployed from an empty disposable PostgreSQL 16 database and `prisma migrate status` reported the schema current. The database test verifies same-batch rejection, cross-batch rejection for the same provider/account key, one-winner concurrent insert behavior, and acceptance for a separate owner's account.

`next build --webpack` remains blocked by the pinned Next 16.3.3 + TypeScript 6 `--showConfig` compatibility failure; the normal production build is successful.

## Final correction — collision preservation

### Commit trail

1. `4c1c3e1855958df2bd88cd5bc5703c1783650212` — `test(import): require claim conflict persistence` (tests-only RED)
2. `34ee4936f536d2a857246bf650a3cf5176bd8588` — `fix(import): persist dedupe conflicts` (GREEN)

### Final data model

- `ImportRow.accountId` and source `dedupeKey` are non-null. The final migration rejects NULL values, closing nullable-unique bypasses.
- `dedupeClaimKey` is separate and nullable. Claiming states (`PARSED`, `PENDING_RECONCILIATION`, `IMPORTED`) must carry it; review/non-claiming states must not, enforced by a PostgreSQL check constraint.
- Unique indexes apply only to the claim key: per batch and per provider/account namespace. Source collision rows retain their non-null `dedupeKey` but persist as `CONFLICT` with no claim.
- `persistImportRowWithDedupeClaim` uses one PostgreSQL transaction and `INSERT ... ON CONFLICT DO NOTHING`; a contention atomically maps to creation of the durable `CONFLICT` row instead of a rejected/lost import row.

### Final verification

- Fresh PostgreSQL 16 migration deploy/status: pass.
- Focused import integration: 4 passed, including same-batch and cross-batch conflicts, concurrent one-winner/one-conflict handling, separate owner/account namespace, and direct NULL-bypass rejection.
- Full unit: 117 passed. Full PostgreSQL-backed integrations: 11 passed, 1 skipped.
- Typecheck, Prisma validation, lint with zero errors (37 generated warnings), and normal production build: pass.
- Explicit Webpack build remains blocked by the documented Next 16.3.3 / TypeScript 6 `--showConfig` compatibility issue.

## Final correction — owner scope, retry, and populated upgrades

### Commit trail

1. `9d790fd009b005709e53850175370fd1d4044fff` — `test(import): cover owner retry migration safety` (tests-only RED)
2. `cb1c1e9499e1cab31b52f74d32cd892541d13b18` — `fix(import): scope claims and preserve retries` (GREEN)

### Corrected persistence behavior

- Every claim command supplies an authenticated UUID owner and a bounded idempotency key. In one transaction, the service resolves both `ImportBatch(id, userId, provider)` and `Account(id, userId)`; cross-owner or cross-account combinations fail before any write. The authoritative batch provider, never a request value, defines the dedupe namespace.
- A deterministic row-ID retry first reads the existing row owner-scoped. It returns the existing result only when batch, account, provider, dedupe/claim intent, idempotency key, fingerprint, exact amount/date, and stable raw payload match. Changed payloads and cross-owner IDs fail closed. Concurrent same-ID retries receive the same comparison after the claim attempt.
- The migration no longer makes `accountId` universally non-null. It preserves nullable legacy preview rows in non-claiming `CONFLICT` state, makes source `dedupeKey` and row idempotency non-null, gives claims only to account-backed eligible rows, and deterministically demotes duplicate legacy namespace rows to `CONFLICT` before creating unique claim indexes.

### Verification

- Fresh deploy/status and focused PostgreSQL import suite: pass — 5 tests, including owner scope, exact retry, changed-payload rejection, collision persistence, concurrency, and a populated-base upgrade.
- The upgrade test applies Task 03's base migration to a separate disposable PostgreSQL database, inserts duplicate eligible rows and a nullable conflict preview, applies Task 11's migration, then proves the deterministic winner/loser claims and preview preservation.
- Full unit: 117 passed. Full PostgreSQL-backed integrations: 12 passed, 1 skipped. Typecheck, Prisma validation, lint with no errors (37 generated warnings), and normal production build: pass.
- Explicit Webpack build remains blocked by the existing Next 16.3.3 / TypeScript 6 `--showConfig` parser incompatibility.
