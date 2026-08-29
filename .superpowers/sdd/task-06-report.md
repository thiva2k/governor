# Task 06 — Balanced posting ledger and deterministic reversals

## Assumptions and public contracts

- API money inputs are positive, two-decimal strings. Domain calculations use `MoneyValue` only.
- `validatePostingSet`, `postingSetAmount`, `ledgerNet`, `calculateTransactionKpiDeltas`, `settlePostingSet`, and `createReversalPostings` are the pure ledger contracts.
- `transitionTransactionState` and `transitionPostingState` return immutable, incremented version descriptors and reject same-state or terminal transitions.
- `createTransactionWriteCommand`, `createTransactionStateTransitionCommand`, and `createReversalWriteCommand` validate unknown command input with Zod and return declarative header/postings/CAS/audit/outbox descriptors; they do not write to Prisma.
- A reversal transaction ID is deterministic (`reversal:<source transaction id>`); every inverse posting ID is deterministic and records `parentPostingId`.
- Partial settlement requires a caller-supplied `SettlementIdFactory`. Every split pending posting yields a UUID residual create record; every settled source posting yields an explicit versioned CAS update. Fully unallocated pending postings remain unchanged, and cleared/pending IDs never overlap.
- Newly created transaction and reversal headers keep `idempotencyKey` on the transaction header. Reversal posting CAS records include user ID, expected version, `expectedReversed: false`, next version, and `reversed: true`.
- Only transaction creation headers use `operation: "CREATE"` and populate `Transaction.idempotencyKey`. State transitions use `operation: "PATCH"` with only the authoritative ID/user/state/version patch fields; their request idempotency is carried by the same-plan unique outbox descriptor.

## RED evidence

Tests-only RED commit: `8182db77d8a45cc05b8411a94a9df12edfcce057`

Author and committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

Command:

```text
rtk pnpm test:unit tests/unit/domain/ledger.test.ts tests/unit/app/transactions/transaction-service.test.ts
```

Result: failed with two failed suites because `src/lib/domain/ledger` and `src/lib/app/transactions/transaction-service` did not yet exist. The first attempt also established that the isolated worktree lacked `node_modules` (`vitest: command not found`); lockfile-pinned dependencies were then installed before rerunning the intended RED command.

## Review-correction RED evidence

Tests-only regression commit: `2d04b093444a97c94f27c600f29ec5508fba0abe`

The focused command failed with five regression failures covering duplicate partial-settlement IDs/no persistence descriptors, missing header idempotency, fabricated state-transition headers, and incomplete stale-version/reversal CAS protection. The test-only commit also updates the pre-review transition/settlement assertions to the corrected persistence-safe contracts.

## Final idempotency-correction RED evidence

Tests-only regression commit: `700070160b4035f7f74251ca007ebe409aef336c`

The focused command failed with two tests: state-transition headers still exposed the request idempotency key and immutable create fields, while no explicit header operation or unique outbox idempotency descriptor existed.

## GREEN evidence

```text
rtk pnpm test:unit tests/unit/domain/ledger.test.ts tests/unit/app/transactions/transaction-service.test.ts
# PASS: 2 files, 15 tests

rtk pnpm test:unit tests/unit
# PASS: 9 files, 80 tests

rtk tsc --noEmit
# PASS: no errors

rtk lint .
# PASS: 0 errors; 37 existing generated-Prisma warnings

rtk proxy pnpm exec prisma validate
# PASS: prisma/schema.prisma valid

rtk proxy pnpm exec next build --webpack (outside the filesystem sandbox)
# PASS: compiled, TypeScript, static generation, and build traces
```

Prisma client generation was required for TypeScript resolution and was run without changing schema or migrations.

## Build gate and concern

`rtk proxy pnpm exec next build --webpack` invoked Next 16.3.3 with Webpack but failed before application compilation:

```text
Build error occurred
Error: Could not parse output from TypeScript's --showConfig.
```

The direct `rtk proxy pnpm exec tsc --showConfig` command succeeds, and `rtk tsc --noEmit` is clean. The same Webpack command succeeds outside the filesystem sandbox, which confirms this is a sandbox-specific Next/TypeScript configuration-parsing limitation rather than an application build failure. No package, Next, TypeScript, schema, or migration change was made to work around it.

## Commits

- `8182db77d8a45cc05b8411a94a9df12edfcce057` — tests-only RED state
- `f37af21b7f1d8994e1b8beb235da02e2cc2f2ace` — original GREEN implementation
- `2d04b093444a97c94f27c600f29ec5508fba0abe` — review-correction tests-only RED state
- Review-correction GREEN implementation commit: current `HEAD` (its final SHA is supplied in the review handoff).
- `700070160b4035f7f74251ca007ebe409aef336c` — final idempotency-correction tests-only RED state
- Final idempotency-correction GREEN implementation commit: current `HEAD` (its final SHA is supplied in the review handoff).
