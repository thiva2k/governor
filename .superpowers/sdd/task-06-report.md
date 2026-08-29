# Task 06 — Balanced posting ledger and deterministic reversals

## Assumptions and public contracts

- API money inputs are positive, two-decimal strings. Domain calculations use `MoneyValue` only.
- `validatePostingSet`, `postingSetAmount`, `ledgerNet`, `calculateTransactionKpiDeltas`, `settlePostingSet`, and `createReversalPostings` are the pure ledger contracts.
- `transitionTransactionState` and `transitionPostingState` return immutable, incremented version descriptors and reject same-state or terminal transitions.
- `createTransactionWriteCommand`, `createTransactionStateTransitionCommand`, and `createReversalWriteCommand` validate unknown command input with Zod and return declarative header/postings/CAS/audit/outbox descriptors; they do not write to Prisma.
- A reversal transaction ID is deterministic (`reversal:<source transaction id>`); every inverse posting ID is deterministic and records `parentPostingId`.

## RED evidence

Tests-only RED commit: `8182db77d8a45cc05b8411a94a9df12edfcce057`

Author and committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

Command:

```text
rtk pnpm test:unit tests/unit/domain/ledger.test.ts tests/unit/app/transactions/transaction-service.test.ts
```

Result: failed with two failed suites because `src/lib/domain/ledger` and `src/lib/app/transactions/transaction-service` did not yet exist. The first attempt also established that the isolated worktree lacked `node_modules` (`vitest: command not found`); lockfile-pinned dependencies were then installed before rerunning the intended RED command.

## GREEN evidence

```text
rtk pnpm test:unit tests/unit/domain/ledger.test.ts tests/unit/app/transactions/transaction-service.test.ts
# PASS: 2 files, 7 tests

rtk pnpm test:unit tests/unit
# PASS: 9 files, 72 tests

rtk tsc --noEmit
# PASS: no errors

rtk lint .
# PASS: 0 errors; 37 existing generated-Prisma warnings

rtk proxy pnpm exec prisma validate
# PASS: prisma/schema.prisma valid
```

Prisma client generation was required for TypeScript resolution and was run without changing schema or migrations.

## Build gate and concern

`rtk proxy pnpm exec next build --webpack` invoked Next 16.3.3 with Webpack but failed before application compilation:

```text
Build error occurred
Error: Could not parse output from TypeScript's --showConfig.
```

The direct `rtk proxy pnpm exec tsc --showConfig` command succeeds, and `rtk tsc --noEmit` is clean. This is an existing Next 16.3.3 / TypeScript 6.0.2 build-tool compatibility concern outside the Task 06 file scope. No package, Next, TypeScript, schema, or migration change was made to work around it.

## Commits

- `8182db77d8a45cc05b8411a94a9df12edfcce057` — tests-only RED state
- GREEN implementation commit: current `HEAD` (its final SHA is supplied in the review handoff).
