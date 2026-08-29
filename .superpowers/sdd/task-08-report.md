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
  owner-scoped cycle CAS, create-only allocation descriptors, executable audit fields,
  and a uniquely idempotent outbox descriptor. It contains no bank transfer or payment
  action.
- Confirmation allocations deliberately align with `PaydayAllocation`: they have no
  allocation version and are `CREATE` only. Their parent cycle comes from the
  authenticated cycle snapshot; the command cannot provide a parent, representation
  state, or an update/overwrite descriptor.
- Reserved allocations are encumbrances only from confirmation until represented;
  flexible allocations are excluded. Commands are deterministic for the same input.
- Editable ordered milestone records drive the exact milestone lifecycle. Only the
  first unfinished milestone advances; reaching a target awaits manual UTC review.
  Manual review consumes an untrusted, small command separately from a trusted,
  owner-scoped DAL aggregate snapshot. That snapshot supplies the full ordered
  milestones, their authoritative count, membership, current versions/states, and
  current balance. It rejects truncated, forged, cross-goal, stale, or out-of-order
  snapshots, so a submitted first milestone alone cannot complete a three-milestone
  goal. Manual review atomically unlocks it and exposes the next milestone, or
  completes the final active goal. Balance decreases cannot regress existing milestone
  state.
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
- Correction-cycle RED commit: `dc5303becf849b895e064435ca09220e99f3b385`
  (`test(payday): cover persistence-boundary regressions`).
- Correction-cycle GREEN commit: `197727123d65641f89478da1c0a03576f98dbc06`
  (`fix(payday): scope persistence-ready write plans`).

## Verification

| Check | Result |
| --- | --- |
| Focused Task 08 unit tests | Pass — 11 tests (including persistence-boundary regressions) |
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
