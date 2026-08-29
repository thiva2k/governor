# Task 09 report — recurring, budgets, and emergency policy

Base: `f2d1437`

## Commits

- `d653c1c` — tests-only RED specification.
- `6af4762` — tests-only contract clarification: the untrusted
  `requestedCategoryId` is checked against the trusted owner-scoped Budget
  category. This replaces an under-specified cross-category fixture mutation;
  it does not weaken filtering of unrelated postings.
- `6737112` — six permitted production files only.

All commits use `thiva2k <178917250+thiva2k@users.noreply.github.com>` as both
author and committer.

## Evidence

- RED: the three new suites initially failed because their specified modules
  did not exist. After the category contract clarification, RED failed for the
  missing requested-category check and service input validation.
- Focused GREEN: 3 files / 8 tests passed.
- Full unit: 17 files / 117 tests passed.
- `pnpm typecheck`: passed.
- `pnpm lint`: exited 0 with 37 pre-existing unused-eslint-disable warnings in
  generated Prisma client files; no lint errors.
- `pnpm prisma validate`: passed.

## Build concern

The required explicit Webpack build was run as
`rtk pnpm exec next build --webpack`, consistent with Next 16's `--webpack`
flag. It failed before application compilation with:

`Could not parse output from TypeScript's --showConfig.`

The same failure reproduced with `rtk proxy pnpm exec next build --webpack`,
which bypasses RTK output handling. `rtk pnpm exec tsc --showConfig` itself
returns valid JSON. This is therefore recorded as a Next/TypeScript toolchain
build concern, not an RTK wrapper failure or a Task 09 source error.
