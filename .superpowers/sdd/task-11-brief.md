# Task 11 — CSV import lifecycle, validation, conflicts, and retry

Base commit: `f2d1437`.

Work only in `/home/thiva/Apps/governor/.worktrees/task11-import` on `feat/task11-import`.

## Exact production scope

- `src/lib/app/import/import-service.ts`
- `src/lib/app/import/import-mapper.ts`
- `src/lib/app/import/import-parser.ts`
- `src/lib/app/import/import-lifecycle.ts`
- `prisma/schema.prisma` for narrowly required ImportBatch/ImportRow lifecycle fields, enums, constraints, and indexes
- one forward-only migration under `prisma/migrations/`

## Exact RED scope

- `tests/unit/app/import/import-parser.test.ts`
- `tests/unit/app/import/import-lifecycle.test.ts`
- `tests/integration/import/import-lifecycle.test.ts`

Do not put tests under `src/`; the plan's `src/lib/app/import/import-lifecycle.test.ts` entry is superseded by the unit-test path above.

## Required parser and mapping behavior

- Parse text supplied by an authenticated upload boundary; do not read arbitrary filesystem paths. Reject empty input, duplicate headers after normalization, missing mapped required fields, ragged rows, NUL bytes, oversized individual fields, malformed quotes, non-finite/zero amounts, invalid dates, and unsupported currency.
- Mapping must explicitly select date and amount columns; merchant/description/provider transaction ID may be optional. Reject mappings to unknown or duplicate columns. The target account is trusted request context, not CSV-controlled.
- Default locale is `en-LK`. Support strict `YYYY-MM-DD` and Sri Lankan `DD/MM/YYYY`; reject ambiguous US-only dates. Support configurable comma/tab delimiter and decimal separator, parentheses/trailing minus for negative values, and grouping only when structurally valid. Convert to canonical exact two-decimal strings using existing MoneyValue utilities—never JS floating point.
- Preserve raw row data for preview/audit, but prevent spreadsheet-formula execution in any later CSV export by exposing a safe cell sanitizer for values beginning with `=`, `+`, `-`, or `@`.

## Dedupe, preview, and conflict behavior

- Primary dedupe key is normalized provider transaction ID scoped to provider/account. When absent, use SHA-256 over canonical `accountId + effectiveDate + signed amount + normalized merchant + normalized description`; never use JavaScript's unstable hash.
- Duplicate rows within one batch are deterministic and cannot both import. A collision with an existing posting/import row becomes `CONFLICT`, never silently overwrites data.
- Preview returns stable row ordering, validation errors, duplicate/conflict status, and a deterministic summary. Parsing/retrying the same batch input and idempotency key must not duplicate rows.
- Supported conflict decisions are `skip`, `replace`, `keep_existing`, and `merge_metadata`. Every decision is explicit, version-checked, owner-scoped, audited, and makes the row user-locked so re-parsing cannot overwrite it.
- `replace` must use the ledger's amendment/reversal model; never mutate or delete historical financial postings. `merge_metadata` may update only non-financial metadata through a persistence-ready CAS descriptor.
- Imported pending rows may enter `PENDING_RECONCILIATION`; later cleared data with the same primary/fallback key can reconcile exactly once to `IMPORTED` through CAS.

## Lifecycle and persistence behavior

- ImportBatch state machine: `CREATED -> PARSED -> REVIEWING -> COMMITTED`; any nonterminal state may fail to `FAILED`. Invalid/backward/terminal transitions fail closed. Persist each change with expected owner/state/version CAS and version+1.
- ImportRow changes likewise require owner through its batch, expected state/version, and version+1. No caller-supplied snapshot alone counts as authorization: application commands must separate untrusted request identifiers from trusted owner-scoped snapshots.
- Commit is all-or-nothing for rows selected as valid/importable. It returns or executes schema-valid transaction/posting/audit/outbox descriptors using the existing balanced-ledger contracts. A failed row must not leave a partially committed batch.
- Store required upload/mapping/idempotency metadata in the schema only where needed. Add executable uniqueness/index constraints for retry and provider/fingerprint lookup. Do not store the raw uploaded file outside the already-audited row payload.
- Full AuditLog and OutboxEvent descriptors must use real schema fields, stable idempotency keys, UTC instants, and local financial dates. Retry/no-change must emit no duplicate event.
- Never log complete CSV rows, account numbers, or sensitive provider metadata.

## TDD and verification

1. Read and follow `karpathy-guidelines` and `rtk-tdd`; use RTK for supported shell commands.
2. Write and commit all RED tests first, preserving actual failure output. Include parser edge cases, owner/stale/terminal matrices, retry/dedupe, user locks, reconciliation, and rollback/atomicity.
3. Implement the smallest GREEN solution and refactor only while green.
4. Generate Prisma client after schema changes and add a forward-only migration. Validate against disposable PostgreSQL 16.
5. Run focused unit tests, the real PostgreSQL integration suite, full unit/integration tests, typecheck, lint, Prisma validate, and production webpack build.
6. Force-add `.superpowers/sdd/task-11-report.md` with RED/GREEN evidence, commands, results, migration evidence, risks, and commit IDs.
7. Use separate RED, GREEN, and report commits; stage only Task 11 files.
8. Author and committer must be exactly `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
9. Do not push and do not merge.

