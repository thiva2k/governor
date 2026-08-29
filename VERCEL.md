# Vercel deployment

Governor is compatible with Vercel Hobby for its web runtime. PostgreSQL, GitHub OAuth, push, and QStash (when configured) are external services; no secret belongs in this repository.

## Environment variables

Set these in the Production and Preview environments as appropriate:

- `DATABASE_URL` — pooled PostgreSQL 16 connection string for Prisma.
- `AUTH_SECRET` — long random Auth.js secret.
- `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET` — GitHub OAuth application credentials.
- `ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID` — immutable numeric GitHub OAuth account ID allowed into this private application.
- `AUTH_REDIRECT_PROXY_URL` — optional stable Auth.js route URL for preview OAuth, for example `https://auth.example.com/api/auth`. Set it in both the stable proxy and Preview environments only when that proxy is configured.

Configure these optional external delivery integrations only when enabling
their corresponding delivery paths:

- `QSTASH_URL`, `QSTASH_TOKEN` — delayed/routine dispatch.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — web-push delivery.

Never expose any of these values through `NEXT_PUBLIC_*`, client props, logs, or screenshots.

## Auth.js GitHub callback

Register the production callback in the GitHub OAuth application as the exact production domain:

`https://YOUR_PRODUCTION_DOMAIN/api/auth/callback/github`

Preview deployments cannot safely use an arbitrary changing Vercel URL as a GitHub callback. Either use a stable preview domain registered with GitHub, or configure an Auth.js redirect proxy. For the proxy approach, deploy a stable auth domain, set `AUTH_REDIRECT_PROXY_URL` to its Auth.js route in both that deployment and Preview, use the same server-side `AUTH_SECRET`, and register `https://YOUR_STABLE_AUTH_DOMAIN/api/auth/callback/github` with GitHub. Do not add secrets to `NEXT_PUBLIC_*` variables.

The app authorizes the immutable provider account ID, not a mutable GitHub login. Keep GitHub scope at the configured `read:user` minimum.

## Prisma deployment

`vercel.json` uses the checked-in `pnpm run vercel-build` command. In order it runs:

```bash
prisma generate
prisma migrate deploy
next build --webpack
```

It intentionally does **not** run `prisma db seed`. If production seed data is required, run the retry-safe seed as a separately approved, one-time release operation after the target database and OAuth owner are verified. `migrate deploy` is forward-only. Test migrations against a disposable PostgreSQL database first; do not run `migrate reset` against Vercel production.

## Cron and delivery behavior

The committed `vercel.json` retains the service-worker security headers. It defines no cron because this checkout has no authenticated cron route. When the routine dispatch route is deployed, add a Vercel Cron only as a reconciliation/weekly-review safety net. Exact delivery correctness must continue to come from `dueAt`, aggregate state/version, and idempotency keys; QStash remains the delayed-delivery provider when configured.

## Pre-release checks

Run lint, typecheck, unit/component suites, Prisma validation, and the production build. Run database integration only with a disposable database. Exercise authenticated dashboard and check-in smoke paths after deploy, then verify the service worker sends no-store headers on `/sw.js`.
