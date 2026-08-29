# Governor

Governor is a private, iPhone-first financial control room. It records financial facts, derives safe-to-spend from cleared ledger data and encumbrances, and deliberately does not initiate bank payments.

## Local setup

Requirements: Node.js 22+, pnpm 10+, and PostgreSQL 16+.

1. Copy `.env.example` to `.env` and replace every placeholder.
2. Create an empty PostgreSQL database and set `DATABASE_URL` to it.
3. Install locked dependencies: `pnpm install --frozen-lockfile`.
4. Generate the client and deploy schema: `pnpm exec prisma generate && pnpm exec prisma migrate deploy`.
5. Seed exactly once (the seed is idempotent): `pnpm exec prisma db seed`.
6. Start the app: `pnpm dev`.

The seed provides one local sample owner, Commercial Bank spending semantics, HNB protected-savings semantics, persisted financial defaults, and representative ledger records. Authenticated runtime access still requires the configured GitHub OAuth owner.

## Verification

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:unit`
- `pnpm test:integration` (requires a disposable PostgreSQL database)
- `pnpm test:components`
- `pnpm test:e2e` (requires an already-installed Playwright browser; this project never downloads one implicitly)
- `pnpm build`
- `pnpm exec prisma validate`

## Architecture and boundaries

- App Router pages are dynamic owner-scoped server projections. Decimal values are serialized as exact strings before a client boundary and LKR/date formatting is centralized.
- Domain/application services under `src/lib/domain` and `src/lib/app` retain financial invariants. Presentation code does not calculate balances client-side.
- Every enabled Server Action authenticates the owner server-side, validates `FormData`, ignores caller-supplied owner IDs, applies version/CAS guards where the model supports them, writes audit/outbox data, and revalidates affected routes.
- Protected savings is a separate account class. When its dashboard visibility is disabled, its balance is omitted from the dashboard view model rather than merely hidden with CSS.
- Financial writes are online-only. The service worker caches static shell assets only; it does not cache financial payloads or queue writes.

## iPhone installation and notifications

In Safari, open Governor, select **Share**, then **Add to Home Screen**. iOS installation and notification behavior is browser/device dependent. Push permission must be granted explicitly; if it is denied, the product uses its in-app status surfaces. No notification or cooldown schedule is treated as a correctness dependency.

## Current MVP limits

- Account sync is manual. Do not enter bank credentials, PINs, or account numbers.
- Existing deterministic mutation services are preserved, but unconfigured persistence adapters leave several financial forms read-only/disabled instead of bypassing authorization, idempotency, audit/outbox, or CAS safeguards. See `.superpowers/sdd/task-16-report.md` for the route matrix and residual gaps.
- CSV upload and bank-provider adapters are not configured in this deployment.
- No bank payment or transfer is initiated by Governor.

Deployment details and environment handling are in [VERCEL.md](VERCEL.md).
