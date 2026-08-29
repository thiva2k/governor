# Task 14 report — read-only bank provider and sync contracts

## Commits

- RED tests: `511d98d851fa3027ccb15395df7a35cde7d594d5` — `test(task14): define bank provider contracts`
- GREEN implementation: `e1dd287a2aa33b0b361d6ce4af80353697051a77` — `feat(task14): add read-only bank sync contracts`

Both commits have author and committer `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

## RED evidence

The RED commit contains only the three bank contract suites and no `src/lib/bank` production module. The initial focused run in the isolated worktree failed before test loading because the worktree had no `node_modules` (`vitest: command not found`). Dependencies were then installed from the existing frozen lockfile before GREEN implementation; no test was weakened. The committed RED imports require the five absent bank modules, so the contract was established before production code.

The tests cover the read-only interface absence of payment/credential/request methods, immutable owner-scoped ManualProvider snapshots, strict owner/date/money/currency/metadata validation, read-only refresh, disconnect CAS descriptors, primary/fallback dedupe precedence, Unicode and separator canonicalization, conflicts, stable ordering, and read-only sync diagnostics.

## GREEN scope

- Added the strictly read-only `BankDataProvider` boundary plus future-only `PaymentInitiationPort` types. The latter is neither implemented nor injected into ManualProvider or synchronization code.
- Added `ManualProvider`, the only provider implementation. It validates and freezes trusted owner-bound account, transaction, and connection snapshots; it exposes only safe account/transaction DTOs and makes no network, credential, scraping, payment, or persistence calls.
- Added safe provider identifiers for `MANUAL`, `NATIONS_TRUST`, `HNB`, and `COMMERCIAL_BANK`, with future-provider OAuth/API-only and server-side encrypted/redacted-token documentation.
- Added deterministic NFKD text normalization and SHA-256 length-prefixed fallback fingerprints. Provider/account/normalized provider transaction ID remains the primary identity. Exact repeats become `DUPLICATE`; changed canonical financial data becomes `CONFLICT`.
- Added a preview-only synchronization contract that returns normalized rows and duplicate/conflict diagnostics. It creates no Transaction, Posting, or other financial write command.

## Verification evidence

- `pnpm test:unit tests/unit/bank/bank-provider.test.ts tests/unit/bank/dedupe.test.ts tests/unit/bank/sync-contract.test.ts` — **3 files, 10 tests passed**.
- `pnpm test:unit` — **30 files, 175 tests passed** after `pnpm exec prisma generate` generated the local client required by pre-existing DAL tests.
- `pnpm exec vitest run` for every integration suite except the environment-gated Auth.js suite — **6 files, 20 passed, 3 skipped**.
- `pnpm test:integration` — blocked only by the pre-existing requirement for `AUTH_TEST_DATABASE_URL` for a disposable PostgreSQL Auth.js database; the failure is in `tests/integration/auth-session.test.ts` before Task 14 behavior is exercised.
- `pnpm typecheck` — passed with no diagnostics.
- `pnpm lint` — passed with **0 errors**; it reports 37 unused-disable warnings in generated Prisma client files, not Task 14 files.
- `pnpm exec prisma generate` and `pnpm exec prisma validate` — passed.
- `pnpm exec prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` — passed. The plan's older `--to-schema-datamodel` flag is removed in Prisma 7; the current documented `--to-schema` form was used.

## Build-gate blockers

- `pnpm build` fails before Task 14 module evaluation: Next.js 16 Turbopack cannot bind its CSS worker port in this execution environment (`Operation not permitted`). Retrying outside the sandbox produces the same environmental restriction.
- The supported Next.js 16 fallback, `pnpm exec next build --webpack`, proceeds through compilation startup but fails on the repository/toolchain-level `Could not parse output from TypeScript's --showConfig`. `pnpm typecheck` itself passes. No build configuration was changed because it is outside Task 14's exact scope.

## Residual risks

- ManualProvider deliberately accepts only already-trusted in-memory snapshots. Persistence of the disconnect descriptor and user-reviewed import writes remain separate Task 5/11 responsibilities.
- Future bank integrations require an official OAuth/API agreement and a dedicated encrypted server-side token store. Banking passwords, PINs, OTPs, card PINs, screen scraping, arbitrary provider requests, and payment initiation remain out of scope.
- A disposable PostgreSQL URL and a build environment that permits Next.js worker execution are required to close the two blocked repository gates.

## Strict TypeScript correction

- RED correction: `556669c21b5eff4d168971e8c5afb20abc4db9fa` — `test(task14): cover strict provider account typing`.
- GREEN correction: `0858b29f86405f8b4e2f48d11a37f2ec9c9c1855` — `fix(task14): narrow manual account flags`.

The prior immutability assertion incorrectly cast a `readonly BankAccount[]` to a mutable array. It now proves immutability with `Object.defineProperty`, without a mutability cast. The RED suite additionally proves that a non-boolean account flag is rejected. The green change replaces the array callback predicate with explicit per-flag `typeof ... !== "boolean"` guards, allowing strict TypeScript to narrow each returned DTO field to `boolean`.

Correction verification:

- Focused Task 14 bank suite — **3 files, 10 tests passed**.
- Full unit suite — **30 files, 175 tests passed**.
- `pnpm typecheck` — passed with no diagnostics.
- Webpack build remains a controller production-environment gate. The controller sandbox reports the known repository/toolchain `Could not parse output from TypeScript's --showConfig` failure; no agent-local build output is claimed as a fresh successful gate without a confirmed zero exit status.

## Sync-boundary hardening correction

- RED correction: `ca638d8b7bf027328d09083468a0156960f1fb55` — `test(task14): harden bank sync boundaries`.
- GREEN correction: `25fe68023e4d6f15955c77556a5b4eecefc793ca` — `fix(task14): harden sync data validation`.

The fallback SHA-256 canonical tuple now includes the provider as a length-prefixed field, so an otherwise identical `MANUAL` row and `HNB` row cannot share a fallback identity. Timestamps now require the canonical millisecond UTC `Z` serialization, rejecting offset-bearing inputs before chronological ordering. Metadata accepts only plain objects with `Object.prototype` or a null prototype, rebuilds accepted objects onto a frozen null-prototype output, rejects class instances and `Date`, blocks `__proto__`/`constructor`/`prototype`, and extends secret-like key rejection to API/private and analogous key material.

Correction verification:

- Focused bank suite — **3 files, 12 tests passed**.
- Full unit suite — **30 files, 177 tests passed**.
- `pnpm typecheck` — passed with no diagnostics.
- `pnpm lint` — passed with 0 errors and 37 generated-Prisma unused-disable warnings.
- `pnpm exec prisma validate` — passed.
- Webpack build remains required in the controller production environment; see the known `--showConfig` toolchain failure above.

## Metadata-key boundary correction

- RED correction: `7a7555319f2705a1f9d4b092b2cfd0f3f14da2a5` — `test(task14): distinguish safe metadata keys`.
- GREEN correction: `4ccc6f763672e481576af765ddbaae48150875f6` — `fix(task14): narrow metadata secret keys`.

The prior secret matcher was unanchored and allowed an optional credential suffix, incorrectly rejecting ordinary field names such as `valid`, `paid`, and `sourceId`. Credential detection now uses an anchored exact-key boundary: `apiKey`, `privateKey`, `accessToken`, `authToken`, password/passcode, PIN/card PIN, OTP, and related token/secret fields remain prohibited while ordinary metadata keys are accepted. Secret-like values continue to be rejected only when they carry an explicit credential label or Bearer form.

Correction verification:

- Focused bank suite — **3 files, 12 tests passed**.
- Full unit suite — **30 files, 177 tests passed**.
- `pnpm typecheck` — passed with no diagnostics.
- `pnpm lint` — passed with 0 errors and 37 generated-Prisma unused-disable warnings.
- `pnpm exec prisma validate` — passed.
- Controller production webpack build remains required and has the known TypeScript `--showConfig` environment/toolchain failure.

## Metadata-value label correction

- RED correction: `96862a4d364609e3e9329e2de048ecf34dcf827c` — `test(task14): reject labeled credential values`.
- GREEN correction: `9dadebb97162848f04c21f8aa822cd80e56bc573` — `fix(task14): reject labeled credential metadata`.

Secret-like values are now rejected when an explicit credential label is paired with a `:` or `=` delimiter, including `token: abc`, `secret=abc`, `passcode: abc`, and authorization/Bearer forms. The matcher requires a label boundary and delimiter, so ordinary prose such as `paid for a valid sourceId` and transaction text such as `tokenized rewards` remains safe metadata.

Correction verification:

- Focused bank suite — **3 files, 12 tests passed**.
- Full unit suite — **30 files, 177 tests passed**.
- `pnpm typecheck` — passed with no diagnostics.
- `pnpm lint` — passed with 0 errors and 37 generated-Prisma unused-disable warnings.
- `pnpm exec prisma validate` — passed.
