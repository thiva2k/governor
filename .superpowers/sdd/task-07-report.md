# Task 07 — Safe-to-spend engine and encumbrance guards

## Assumptions

- The approved plan lists `src/lib/app/safe-to-spend/safe-to-spend.test.ts` among exact files, but the brief separately designates `tests/unit/app/safe-to-spend.test.ts` as the explicit RED source of truth. The suite exists only at that explicit RED path; no duplicate `src` test was created.
- A duplicate encumbrance is identified by its stable `id`. Identical canonical source records are counted once; the same id with a different amount, state, date, priority, or represented flag fails closed.
- A recompute marker uses version `0` as the expected absent-marker version. `CREATE` advances it to `1`; a matching source version and deterministic input/result fingerprint is `NOOP`; any other source/fingerprint combination is `UPDATE` and advances the current marker version.

## Contract delivered

- The pure domain engine uses `MoneyValue` for all money operations and returns two-decimal strings from the app command.
- It derives the spending balance from non-terminal cleared spending-account postings, shows signed pending spending postings separately, includes transfer postings in the real account balance, and never classifies the transaction kind as income, expense, or budget usage.
- Essential/important recurring residuals through the next local salary date, unrepresented confirmed/reserved/partially-consumed allocations, and the safety buffer are each subtracted exactly once. Optional, terminal, after-payday, represented, pending-bank, and discretionary-ceiling values are excluded.
- The app command performs validation and produces a declarative, deterministic `CREATE`/`UPDATE`/`NOOP` marker CAS with expected/next versions, owner/period scope, source version, and a canonical input/result fingerprint. It performs no DB writes and uses no clock or randomness.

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

## Concerns

- No schema, migration, UI, database write, timestamp, random value, or network mutation was added. Nothing was pushed.
