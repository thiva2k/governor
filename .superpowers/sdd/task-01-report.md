# Task 01 Report: Foundation scaffold and baseline tooling

## Summary
- Implemented Task 01 Task 01 foundation scaffold for Next.js/React app shell, strict TypeScript, ESLint flat config, Tailwind v4/PostCSS setup, Playwright baseline config, Prisma schema stub, environment validator, CI workflow, and README.
- Maintained baseline scope: no domain models or later-task behavior were introduced.
- Kept the controller’s installed dependency versions as-is and aligned scripts/config to Next 16 + ESLint 9 / Prisma 7 / TS 6 behavior.

## Files added/updated
- `package.json`
- `pnpm-lock.yaml`
- `.gitignore` (unchanged)
- `tsconfig.json`
- `next.config.mjs`
- `eslint.config.mjs`
- `postcss.config.mjs`
- `tailwind.config.ts`
- `prisma/schema.prisma`
- `src/app/layout.tsx`
- `src/app/page.tsx`
- `src/app/globals.css`
- `src/app/icon.tsx`
- `src/lib/theme/tokens.css`
- `src/lib/env.ts`
- `vitest.config.ts`
- `vitest.integration.config.ts`
- `vitest.components.config.ts`
- `playwright.config.ts`
- `.env.example`
- `.github/workflows/ci.yml`
- `README.md`
- `next-env.d.ts`
- `tests/integration/` (created for empty pass-with-no-tests baseline)
- `tests/components/` (created for empty pass-with-no-tests baseline)

## RED evidence (before implementation)
- `pnpm test:unit tests/unit/bootstrap/foundation.test.ts`
  - Failed with `tsconfig.json should exist` (`fs.existsSync` assertion failed).
- `pnpm test:e2e tests/e2e/bootstrap.spec.ts`
  - Failed because Playwright browser binary was unavailable (`Executable doesn't exist ... chrome-headless-shell-linux64`).

## GREEN evidence (post Task 01 scaffold)
- `pnpm test:unit tests/unit/bootstrap/foundation.test.ts`
  - PASS, all assertions.
- Required Task 01 script checks (baseline):
  - `pnpm lint` → pass (exit 0)
  - `pnpm typecheck` → pass (exit 0)
  - `pnpm test:unit` → pass (exit 0)
  - `pnpm test:integration` → pass with no tests by design (exit 0)
  - `pnpm test:components` → pass with no tests by design (exit 0)

## Required command outcomes after Task 01
- `pnpm lint` → PASS (exit 0)
- `pnpm typecheck` → PASS (exit 0)
- `pnpm test:unit` → PASS (exit 0)
- `pnpm test:integration` → PASS (exit 0, empty suite)
- `pnpm test:components` → PASS (exit 0, empty suite)
- `pnpm test:e2e` → FAIL (exit 1): webServer unable to start; Next dev cannot bind to `127.0.0.1:3000` in this sandbox (`listen EPERM`).
- `pnpm build` → FAIL (exit 1): Next 16 Turbopack internal panic while writing endpoint `/page` (CSS transform path, `EPERM` while binding port in child process).
- `pnpm exec prisma validate` → FAIL (exit 1): outbound DNS failure to `binaries.prisma.sh` (`EAI_AGAIN`) in this environment.

## Versions / assumptions
- App stack from current installation:
  - next `16.3.3`
  - react `19.2.8`
  - react-dom `19.2.8`
  - TypeScript `6.0.2`
  - @prisma/client/prisma `7.10.0`
  - tailwindcss `4.3.3`
  - @tailwindcss/postcss `4.3.3`
  - ESLint `9.39.3`
  - @playwright/test `1.62.1`
  - vitest `4.1.11`
- Assumed controller can run external service bindings (playwright browsers, Prisma schema download, Next dev/build socket/process operations) outside strict sandbox.

## Commit
- Intended commit message: `chore: scaffold Governor application foundation`
- Author: `thiva2k <178917250+thiva2k@users.noreply.github.com>`
- Commit SHA: recorded after commit below

## Concerns / remaining actions
1. E2E and build verification are blocked by environment/runtime limitations, not Task 01 source code:
   - Playwright web server cannot bind in this sandbox.
   - Next build currently hits a Turbopack sandbox/process restriction.
   - Prisma validate requires downloading schema engine binaries.
2. Playwright web suite and final build should be re-run in controller/CI environment with full network/process/bind permissions.
3. If CI disallows external browser downloads in this same policy, run `pnpm exec playwright install chromium` in controller before `pnpm test:e2e`.

## Follow-up stabilization (after checkpoint `15d50c67e93eae4f7bccde8012ffe79c48f72f94`)

### Files changed
- `package.json`, `pnpm-lock.yaml`: pin direct package versions, add direct `dotenv` 17.2.3 for Prisma configuration, mark the project as ESM, remove the ineffective Turbopack environment workaround, and make the unit script rely on its config include.
- `tsconfig.json`: retain strict mode and path aliases while removing deprecated `baseUrl` and `ignoreDeprecations` settings. A temporary no-`baseUrl` type-check confirmed the current bundler resolver supports the alias mapping.
- `prisma.config.ts` (new), `prisma/schema.prisma`, `.gitignore`: move the database URL configuration to the Prisma 7 config file and use the `prisma-client` generator with explicit ESM output at `src/generated/prisma`; generated client output is ignored.
- `vitest.config.ts`: include the authoritative `tests/bootstrap/` location. `tests/bootstrap/foundation.test.ts` replaces the prior `tests/unit/bootstrap/foundation.test.ts` path.
- `.env.example`, `src/lib/env.ts`, `README.md`: document and validate only the database configuration that the foundation actually consumes; all example values are placeholders.
- `.github/workflows/ci.yml`: run on `main` and `feat/**` pushes (plus pull requests) and install Chromium with Playwright’s `--with-deps` CI command.

### Documentation decisions
- Next.js 16 documentation confirms Turbopack is the default production builder and `next build` is the supported baseline CLI form. The unsupported `NEXT_DISABLE_TURBOPACK` workaround was removed rather than retained to mask the nested sandbox.
- Prisma 7 documentation places datasource URLs in `prisma.config.ts` and requires the `prisma-client` generator’s explicit output. The config loads `.env` via direct `dotenv`; it supplies a datasource only when `DATABASE_URL` is present so source-only type-checking remains credential-free.
- Vitest 4 documentation identifies explicit ESM as the supported remedy for the native config-loader warning. The root `"type": "module"` convention removes the warning without suppressing it.
- Tailwind 4 remains CSS-first (`@import "tailwindcss"`) through `@tailwindcss/postcss`; the required `tailwind.config.ts` is preserved but no v3 directives/config wiring were added. The app shell does not import remote fonts.

### Tests added or changed
- Moved the foundation test to the task-specified `tests/bootstrap/foundation.test.ts` path and strengthened it to guard the strict TypeScript, supported Next build script, ESM Vitest convention, Prisma 7 config/generator, Tailwind CSS-first import, exact Prisma CLI/client versions, CI trigger/browser install contract, and placeholder-only foundation environment file.

### Follow-up RED evidence
- `pnpm test:unit tests/unit/bootstrap/foundation.test.ts` initially failed 3 assertions: `prisma.config.ts` was missing, the configuration still used the old Prisma/TypeScript/build conventions, and `.env.example` contained undeclared later-feature settings. It also printed Vitest’s ESM config-loader warning.
- After moving the test contract to the task-specified location, it failed while `vitest.config.ts` still only included `tests/unit/**`.
- `pnpm typecheck` initially failed after the Prisma 7 config used eager `env("DATABASE_URL")`: Prisma loaded the config during type-check setup and threw `PrismaConfigEnvError` without runtime credentials. The conditional datasource configuration fixed that source-only gate.

### Follow-up GREEN evidence
- `pnpm test:unit tests/bootstrap/foundation.test.ts` → PASS: 1 file, 4 tests; no Vitest config-loader warning.
- `pnpm lint` → PASS (exit 0).
- `pnpm typecheck` → PASS (exit 0).
- `pnpm test:unit` → PASS: 1 file, 4 tests.
- `pnpm test:integration` → PASS (exit 0; no tests by foundation design).
- `pnpm test:components` → PASS (exit 0; no tests by foundation design).
- `pnpm install --frozen-lockfile --offline --store-dir /tmp/governor-pnpm-store` → PASS; lockfile is current.

### Remaining controller-only checks
- `pnpm test:e2e` → attempted, exit 1. Playwright’s configured Next web server cannot bind to `127.0.0.1:3000` in this nested sandbox (`listen EPERM` confirmed with the same Next command). Run in CI/controller after `pnpm exec playwright install --with-deps chromium`.
- `pnpm build` → attempted, exit 1. Supported `next build` reaches Next 16 Turbopack then fails creating a child-process port during CSS processing (`Operation not permitted`), a sandbox restriction.
- `pnpm exec prisma validate` → attempted, exit 1 after `Loaded Prisma config from prisma.config.ts`; DNS resolution for `binaries.prisma.sh` fails with `EAI_AGAIN`, preventing schema-engine download.

### Follow-up commit
- Message: `fix: stabilize Governor application foundation`
- SHA: recorded in the final controller handoff after commit creation.
- Author: verified after commit creation.

## Review fix (Terra)

### RED evidence
- `pnpm test:unit tests/bootstrap/foundation.test.ts tests/bootstrap/icon.test.ts` → failed as intended: `vitest.config.ts` omitted `tests/unit/**/*.test.ts`, and `Icon()` returned JSX instead of a `Response`.

### GREEN evidence
- Replaced the JSX metadata route with documented `ImageResponse` output and exported `size` plus `contentType`; added the executable `tests/unit/discovery.test.ts` contract.
- `pnpm test:unit tests/bootstrap/foundation.test.ts tests/bootstrap/icon.test.ts` → PASS: 2 files, 5 tests.
- `pnpm lint` → PASS; `pnpm typecheck` → PASS.
- `pnpm test:unit` → PASS: 3 files, 6 tests; explicit bootstrap path → PASS: 1 file, 4 tests; explicit unit path → PASS: 1 file, 1 test.
- `pnpm test:integration` and `pnpm test:components` → PASS with no tests by foundation design.
- `pnpm exec prisma validate` → PASS.
- `pnpm exec next build --webpack` initially failed only in the nested sandbox because Next's TypeScript child process returned empty `--showConfig` stdout. Retried outside that restriction → PASS, including compilation, type checking, static generation, and `/icon`.
- Added `next-env.d.ts` to `.gitignore`, removed it from tracking, and retained its `tsconfig.json` include together with Next 16 generated-type includes and `jsx: react-jsx`.
