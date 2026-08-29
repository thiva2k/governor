# Task 05 RED reconstruction evidence (base commit `cfca0eb8c5f9d6e87990449d98e052f0df9ab93f`)

This is a reconstructed, disposable reproduction (not a chronological git history).

- Created disposable archive at `/tmp/governor-task05-red` from commit `cfca0eb8c5f9d6e87990449d98e052f0df9ab93f` via `git archive`.
- Overlaid only the corrected Task 05 RED test files:
  - `tests/unit/policy/owner-policy.test.ts`
  - `tests/unit/app/actions-authorize.test.ts`

Executed command:
```bash
cd /tmp/governor-task05-red && (ls node_modules >/dev/null 2>&1 || ln -s /home/thiva/Apps/governor/.worktrees/governor-mvp/node_modules node_modules) && rtk pnpm test:unit tests/unit/policy/owner-policy.test.ts tests/unit/app/actions-authorize.test.ts
```

Observed result excerpt:
```text
FAIL  tests/unit/app/actions-authorize.test.ts [ tests/unit/app/actions-authorize.test.ts ]
Error: Cannot find module '/src/lib/policy/owner-policy' imported from /tmp/governor-task05-red/tests/unit/app/actions-authorize.test.ts

FAIL  tests/unit/policy/owner-policy.test.ts [ tests/unit/policy/owner-policy.test.ts ]
Error: Cannot find module '/src/lib/policy/owner-policy' imported from /tmp/governor-task05-red/tests/unit/policy/owner-policy.test.ts
```

Cleanup performed:
- Removed `/tmp/governor-task05-red` after capture.
