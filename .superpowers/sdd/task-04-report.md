# Task 04 report — Auth.js boundary

## Scope and implementation

- Added Auth.js `5.0.0-beta.30`, the current Auth.js v5 package form documented by
  Auth.js (`next-auth@beta`), with GitHub OAuth and `database` session strategy.
- Added canonical App Router route wiring at
  `src/app/api/auth/[...nextauth]/route.ts`: `GET` and `POST` are exported from
  the central `auth.ts`. GitHub's callback remains Auth.js's canonical
  `/api/auth/callback/github`; no competing callback route exists.
- Added the Next.js 16 root `proxy.ts`. It delegates through Auth.js, protects
  UI and non-Auth API paths, excludes Auth.js endpoints and Next/public asset
  paths, and sends unauthenticated requests to `/api/auth/signin` with a
  `callbackUrl`. This prevents the sign-in endpoint from entering a redirect
  loop.
- Added server session access through `src/lib/auth/session.ts` and the minimal
  server-side lazy Prisma singleton. Environment values are read only in
  `auth.ts` and `src/lib/prisma.ts`.

## Security decisions

- Authorization is pure and read-only. It accepts only `account.provider ===
  "github"` and an exact match on a decimal `providerAccountId` supplied by
  `ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID`; login/usernames are never considered.
  Missing account/provider/ID, non-numeric IDs, and mismatches deny access.
- GitHub requests only `read:user`; dangerous email account linking is
  explicitly disabled. Auth.js retains its production secure-cookie defaults.
- Sessions are database sessions. The default Auth.js session object is used;
  this code never adds `access_token` or `refresh_token` to client sessions and
  does not log secrets or tokens.
- `.env.example` contains placeholders only plus the numeric owner-ID example
  (`178917250`); no real credentials or the disposable database URL were
  written to the repository.

## Adapter mapping proof

Task 03 intentionally gives the financial table the Prisma delegate
`financialAccount` (`@@map("Account")`) and auth persistence the separate
`authAccount` delegate (`@@map("AuthAccount")`). Therefore this task uses the
small custom `createPrismaAuthAdapter` rather than incorrectly applying the
standard `PrismaAdapter`, which requires an `account` delegate.

The adapter maps all Auth.js user, account, session, and verification-token
operations to `user`, `authAccount`, `session`, and `verificationToken`. Its
live test creates a user, links a GitHub account, creates a database session,
directly reads the row through `prisma.authAccount`, then resolves it via
`getUserByAccount` and `getSessionAndUser`. It passed against the supplied
fresh disposable PostgreSQL database. No Prisma schema or migration changed;
the financial SQL table `Account` remains untouched.

## Documentation decisions

- Context7: Auth.js `/nextauthjs/next-auth` confirmed the centralized
  `auth.ts` handler export, Next.js 16 `proxy.ts`, authorized callback pattern,
  GitHub provider configuration, database adapters, and adapter method
  contract.
- Context7: Next.js `/vercel/next.js/v16.2.9` confirmed root `proxy.ts`, named
  `proxy` export, matcher exclusions, and App Router route-handler conventions.
- Context7: Prisma `/prisma/web` confirmed that `@@map` decouples Prisma
  delegates from database table names.
- Local Next.js 16 documentation read before implementation:
  `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md`,
  `15-route-handlers.md`, and `03-file-conventions/proxy.md`. In particular,
  Next.js 16 uses `proxy.ts`, allows one root proxy, and defaults proxy runtime
  to Node.js.

## TDD evidence

- RED: `rtk pnpm test:unit tests/unit/auth/auth-route.test.ts
  tests/unit/auth/proxy.test.ts` failed because the callback/proxy modules did
  not exist. A subsequent RED for the required server-session helper failed
  because `src/lib/auth/session.ts` did not exist.
- GREEN: the focused auth suite passed with 19 tests. It directly covers missing
  account/provider/ID, wrong provider, nonnumeric ID, mismatch, exact match,
  canonical route exports, session helper, asset/Auth endpoint bypass,
  authenticated routes, redirect destination, and root proxy wiring.

## Verification

- `rtk pnpm exec prisma validate` — passed.
- `rtk pnpm exec prisma generate` — passed; generated client had no tracked
  change.
- `DATABASE_URL=<disposable DB> rtk pnpm exec prisma migrate deploy` — passed;
  the existing initial migration applied successfully.
- `AUTH_TEST_DATABASE_URL=<disposable DB> rtk pnpm test:integration
  tests/integration/auth-session.test.ts` — passed, proving `AuthAccount` and
  database session persistence.
- `rtk pnpm test:unit` — 7 files, 39 tests passed.
- `AUTH_TEST_DATABASE_URL=<disposable DB> rtk pnpm test:integration` — 2
  files, 7 tests passed and 1 expected environment-absence test skipped.
- `rtk pnpm typecheck` — passed.
- `rtk pnpm lint` — completed with the pre-existing generated Prisma
  `unused eslint-disable` warnings only (0 errors).
- `next build` with Turbopack could not complete in this sandbox because its
  CSS worker attempts to bind a port (`Operation not permitted`). A webpack
  fallback compiled, typechecked, generated all static pages, finalized page
  optimization, and wrote `.next/BUILD_ID`; the controller will run the normal
  production build outside the sandbox.

## Commit

`20c1e2f5124988de218babf475c0eec4f3972281` — `feat(auth): add GitHub OAuth
boundary`, authored by `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

## Concern

The normal Turbopack production build is an environment limitation, not a
reported compile/type/auth failure; it needs confirmation outside this sandbox.

## Review-fix follow-up

### Security changes

- Public Auth routing is now exact: only `/api/auth` and `/api/auth/...` are
  exempt. Similar API prefixes such as `/api/authentication` and
  `/api/authz/...` remain protected and redirect an unauthenticated request to
  the canonical sign-in endpoint.
- The custom adapter deliberately discards OAuth `access_token`,
  `refresh_token`, `id_token`, and other unneeded token metadata at the write
  boundary. Governor has no post-sign-in GitHub API use, so retaining these
  credentials adds risk without MVP value. Only user/provider/account linkage
  data required by Auth.js database sessions and provider lookup persists.
- `auth.ts`, the Prisma client factory, adapter, and server session helper now
  import `server-only`. Current Next.js 16 Context7 and local docs say Next.js
  handles this import and direct package installation is optional, so no new
  dependency was added. Vitest explicitly mocks that framework marker.

### RED–GREEN coverage

- RED: `rtk pnpm test:unit tests/unit/auth/auth-route.test.ts
  tests/unit/auth/proxy.test.ts` failed for `/api/authentication` and
  `/api/authz/roles`, proving the former broad prefix was unsafe.
- GREEN: the same focused command passed with 27 tests after exact Auth-route
  matching. It also covers missing/empty/malformed allowed-ID configuration
  fail-closed behavior and invokes the root proxy through the Auth.js wrapper.
- Live adapter coverage is in `tests/integration/auth-session.test.ts`. It
  supplies representative OAuth token strings, asserts their database columns
  are null and their adapter return fields undefined, then covers not-found,
  update/delete user and session, link/unlink account, and one-time
  verification-token behavior.

### Follow-up verification

- `AUTH_TEST_DATABASE_URL=<disposable DB> rtk pnpm test:integration
  tests/integration/auth-session.test.ts` — passed.
- `rtk pnpm test:unit` — 7 files, 47 tests passed.
- `AUTH_TEST_DATABASE_URL=<disposable DB> rtk pnpm test:integration` — 2
  files, 7 tests passed and 1 expected environment-absence test skipped.
- `rtk pnpm typecheck` — passed.
- `rtk pnpm lint` — 0 errors; only the existing 37 generated-Prisma warnings.
- `AUTH_SECRET=<placeholder> ... rtk pnpm exec next build --webpack` — passed:
  compiled, typechecked, generated all static pages, and collected build
  traces.

### Commit and author

`9c9233f7d8e5fc674c7a8e4d5fce78d5a0caa566` — `fix(auth): harden OAuth
boundary`, authored by `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

## Root proxy matcher test follow-up

- Added behavioral coverage in `tests/unit/auth/proxy.test.ts` for the exported
  root `proxy.ts` `config`. It calls the local Next 16.3.3 experimental testing
  utility `unstable_doesMiddlewareMatch` from
  `next/experimental/testing/server`: that is the actual package export in this
  installed version. The local and Context7 Next 16 docs describe the same
  proxy-matcher behavior under the newer name `unstable_doesProxyMatch`.
- Cases cover exact Auth endpoints (`/api/auth` and
  `/api/auth/callback/github`), similarly prefixed protected APIs
  (`/api/authentication`, `/api/authz/roles`), protected UI/API candidates,
  and Next/public static assets.
- Sensitivity RED: temporarily restoring the former broad `api/auth` matcher
  made the matcher test fail exactly for `/api/authentication` and
  `/api/authz/roles`; the exact `api/auth(?:/|$)` matcher was restored before
  commit.
- GREEN: `rtk pnpm test:unit tests/unit/auth/auth-route.test.ts
  tests/unit/auth/proxy.test.ts` passed (2 files, 38 tests).
- `rtk pnpm test:unit` passed (7 files, 58 tests); `rtk pnpm typecheck`
  passed; `rtk pnpm lint` had 0 errors and only the existing 37 generated
  Prisma warnings.
- Matcher test commit: `2cbe8b78847c0d3c0f917f76de92c291ead0d9b8` —
  `test(auth): cover root proxy matcher`, authored by `thiva2k
  <178917250+thiva2k@users.noreply.github.com>`.
