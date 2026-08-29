# Vercel deployment

Governor is compatible with Vercel Hobby for its web runtime. PostgreSQL, GitHub OAuth, push, and QStash (when configured) are external services; no secret belongs in this repository.

## Environment variables

Set these in the Production and Preview environments as appropriate:

- `DATABASE_URL` — pooled PostgreSQL 16 connection string for Prisma.
- `AUTH_SECRET` — long random Auth.js secret.
- `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET` — GitHub OAuth application credentials.
- `ALLOWED_GITHUB_PROVIDER_ACCOUNT_ID` — immutable numeric GitHub OAuth account ID allowed into this private application.

The following are placeholders only until their matching delivery adapters are deployed:

- `QSTASH_URL`, `QSTASH_TOKEN` — delayed/routine dispatch.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — web-push delivery.

Never expose any of these values through `NEXT_PUBLIC_*`, client props, logs, or screenshots.

## Auth.js GitHub callback

Register the production callback in the GitHub OAuth application as:

`https://YOUR_DEPLOYMENT/api/auth/callback/github`

The app authorizes the immutable provider account ID, not a mutable GitHub login. Keep GitHub scope at the configured `read:user` minimum.

## Prisma deployment

During a deployment or release job, run:

```bash
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm exec prisma db seed
```

`migrate deploy` is forward-only. Test migrations against a disposable PostgreSQL database first; do not run `migrate reset` against Vercel production.

## Cron and delivery behavior

The committed `vercel.json` retains the service-worker security headers. It defines no cron because this checkout has no authenticated cron route. When the routine dispatch route is deployed, add a Vercel Cron only as a reconciliation/weekly-review safety net. Exact delivery correctness must continue to come from `dueAt`, aggregate state/version, and idempotency keys; QStash remains the delayed-delivery provider when configured.

## Pre-release checks

Run lint, typecheck, unit/component suites, Prisma validation, and the production build. Run database integration only with a disposable database. Exercise authenticated dashboard and check-in smoke paths after deploy, then verify the service worker sends no-store headers on `/sw.js`.
