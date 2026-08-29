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
