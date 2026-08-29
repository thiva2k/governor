# Task 08 report — Payday workflow and savings-goal state machine

## Scope and assumption

Implemented only the five production files specified by the brief, plus the two exact
RED test files. The plan's `src/lib/app/savings-goals/savings-goals.test.ts` was not
created: the explicit `tests/unit/app/savings-goals/savings-goal-state-machine.test.ts`
path is the source of truth, so no duplicate suite exists.

## Delivered behavior

- `MoneyValue` arithmetic is used for all payday allocation totals and encumbrances;
  accepted monetary commands are positive, exact `DECIMAL(14,2)` strings.
- The versioned payday matrix is explicit, terminal `CLOSED` rejects all events, and
  proposed allocation edits are the only same-state transition. Confirmation emits an
  owner-scoped cycle CAS, allocation upsert descriptors, audit event, and uniquely
  idempotent outbox descriptor. It contains no bank transfer or payment action.
- Reserved allocations are encumbrances only from confirmation until represented;
  flexible allocations are excluded. Commands are deterministic for the same input.
- Editable ordered milestone records drive the exact milestone lifecycle. Only the
  first unfinished milestone advances; reaching a target awaits manual UTC review.
  Manual review atomically unlocks it and exposes the next milestone, or completes the
  final active goal. Balance decreases cannot regress existing milestone state.
- Protected-savings HIDDEN/VISIBLE is an owner-scoped, versioned `UserSettings` CAS
  descriptor and is isolated from financial calculations.

## TDD and commits

- Genuine RED evidence: focused command failed with both target modules absent after
  the final test stabilization (two failed suites; process exit 1).
- Tests-only RED commit: `af74752c671387305a78c7c30a903c404dc8b3fe`
  (`test(payday): define workflow and savings-goal contracts`).
- GREEN commit: `fc6bbc7d94d6151c95490cb7920e35fec2452dce`
  (`feat(payday): add allocation and milestone workflows`).
- Both commits use author and committer `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

## Verification

| Check | Result |
| --- | --- |
| Focused Task 08 unit tests | Pass — 11 tests |
| Full unit suite | Pass — 14 files, 109 tests |
| `pnpm typecheck` | Pass |
| `pnpm lint` | Pass with 0 errors; 37 pre-existing generated-Prisma warnings |
| `pnpm exec prisma validate` | Pass |
| `pnpm exec next build --webpack` | Controller follow-up required outside this sandbox |

The local webpack build wrapper failed before app compilation with Next reporting it
could not parse TypeScript `--showConfig`; direct `pnpm exec tsc --showConfig` succeeds.
The default Turbopack build separately failed on the sandbox port-binding restriction.
Neither affects the five Task 08 files; the controller will rerun the webpack build in
an unsandboxed environment. No push or financial/bank execution was performed.
