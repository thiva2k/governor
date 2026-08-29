# Task 07 — Safe-to-spend engine and encumbrance guards

## Assumptions

- The approved plan lists `src/lib/app/safe-to-spend/safe-to-spend.test.ts` among exact files, but the brief separately designates `tests/unit/app/safe-to-spend.test.ts` as the explicit RED source of truth. The suite exists only at that explicit RED path; no duplicate `src` test was created.
- A duplicate encumbrance is identified by its stable `id`. Identical canonical source records are counted once; the same id with a different amount, state, date, priority, or represented flag fails closed.
- A recompute marker is scoped to `userId` and `periodKey`, and uses version `0` as the expected absent-marker version. `CREATE` advances it to `1`. Source versions are non-negative safe integers under a complete-snapshot policy: the same source version and fingerprint is `NOOP`; the same source version with a different fingerprint fails closed; a lower version is stale; only a higher version performs `UPDATE` and advances the marker version.

## Contract delivered

- The pure domain engine uses `MoneyValue` for all money operations and returns two-decimal strings from the app command.
- It derives the spending balance from non-terminal cleared spending-account postings, shows signed pending spending postings separately, includes transfer postings in the real account balance, and never classifies the transaction kind as income, expense, or budget usage.
- Essential/important residuals from every nonterminal recurring state through and including the next local salary date, unrepresented confirmed/reserved/partially-consumed allocations, and the safety buffer are each subtracted exactly once. Optional, paid/skipped/cancelled, after-payday, represented, pending-bank, and discretionary-ceiling values are excluded.
- Local dates use strict calendar-component validation, including leap years; invalid normalized dates such as `2026-02-30` and `2026-04-31` are rejected.
- The app command validates every externally supplied posting, recurring, and allocation enum before domain mapping. It produces a declarative, deterministic `CREATE`/`UPDATE`/`NOOP` marker CAS with current marker `userId`/`periodKey` scope validation, expected/next versions, source version, and a canonical input/result fingerprint. It performs no DB writes and uses no clock or randomness.
- `transactionKind` is the exact `EXPENSE | INCOME | TRANSFER | SAVINGS | ADJUSTMENT` union and is validated at the app boundary. It remains deliberately unused for safe-to-spend balance classification.

## Immutable RED evidence

- Commit: `75b899684c07460f8726c51b559156ce0df786d7` — `test(safe-to-spend): define recompute contract`
- Author and committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`
- Command: `rtk pnpm test:unit tests/unit/app/safe-to-spend.test.ts`
- Result: failed as intended before production code, solely with `Cannot find module '../../../src/lib/app/safe-to-spend/calculate-safe-to-spend'` (0 collected tests).

## GREEN evidence and gates

- Commit: `f5de8f9d5b983216d2efc12ac779a9fb6144afe4` — `feat(safe-to-spend): add deterministic recompute engine`
- Author and committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`
- `rtk pnpm test:unit tests/unit/app/safe-to-spend.test.ts` — 9 passed.
- `rtk pnpm test:unit` — 12 files and 94 tests passed.
- `rtk pnpm typecheck` — no errors.
- `rtk pnpm lint` — passed with 37 existing warnings in generated Prisma files and no errors.
- `rtk pnpm exec prisma validate` — schema valid.
- `rtk pnpm exec next build --webpack` — completed successfully outside the sandbox after the sandbox blocked Next child-process creation; compilation, TypeScript, static generation, optimization, and trace collection all passed.

## Review correction RED/GREEN evidence

- RED commit: `cbc74cb3081b5e133ffa91fea96709ffdc7a097e` — `test(safe-to-spend): cover conservative recompute guards`
- GREEN commit: `dc2506629c327e8cfb0f3acd531a63f940fff392` — `fix(safe-to-spend): harden recompute snapshots`
- Both commits have author and committer `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
- New RED command: `rtk pnpm test:unit tests/unit/app/safe-to-spend.test.ts`; it failed before production changes because the old app boundary required the retired owner/period snapshot shape.
- New GREEN command: `rtk pnpm test:unit tests/unit/app/safe-to-spend.test.ts` — 13 passed.
- `rtk pnpm test:unit` — 12 files and 98 tests passed.
- `rtk pnpm typecheck` — no errors.
- `rtk pnpm lint` — passed with the same 37 generated-Prisma warnings and no errors.
- `rtk pnpm exec prisma validate` — schema valid.
- `rtk pnpm exec next build --webpack` — compilation, TypeScript, static generation, optimization, and trace collection passed.

## Transaction-kind correction evidence

- RED commit: `fc63839d17c7259d1e57e70d7e4e9b09e7f0b924` — `test(safe-to-spend): reject unknown transaction kinds`
- GREEN commit: `8a2a25f7f6f9c90a1921d4f0d717d1e560b694e3` — `fix(safe-to-spend): validate transaction kinds`
- Both commits have author and committer `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
- The RED focused suite failed because an external `transactionKind: "REFUND"` passed validation. The GREEN suite passed 13 tests; full unit tests passed 98 tests; typecheck, lint (37 generated warnings only), Prisma validation, and the webpack production build passed.

## Concerns

- No schema, migration, UI, database write, timestamp, random value, or network mutation was added. Nothing was pushed.
