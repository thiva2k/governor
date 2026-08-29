# Governor

Governor is a private, iPhone-first financial control room. It records financial facts, derives safe-to-spend from cleared ledger data and encumbrances, and deliberately does not initiate bank payments.

## Local setup

Requirements: Node.js 22+, pnpm 10+, and PostgreSQL 16+.

1. Copy `.env.example` to `.env` and replace every placeholder.
2. Create an empty PostgreSQL database and set `DATABASE_URL` to it. For `prisma migrate diff`, optionally set `SHADOW_DATABASE_URL` to a separate disposable database; never reuse `DATABASE_URL` for the shadow database.
3. Install locked dependencies: `pnpm install --frozen-lockfile`.
4. Generate the client and deploy schema: `pnpm exec prisma generate && pnpm exec prisma migrate deploy`.
5. Seed the local database explicitly once: `pnpm exec prisma db seed`. The seed is retry-safe, but it is never part of a deployment build.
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
- Every enabled Server Action authenticates the owner server-side, validates `FormData`, ignores caller-supplied owner IDs, applies version/CAS guards where the model supports them, writes audit/outbox data, and revalidates affected routes. Exact retries of visibility and full-settings writes are no-ops; changed reuse of an idempotency key is a conflict before a stale or uniqueness failure.
- CSV preview atomically claims the provider/account dedupe namespace. A concurrent identical provider ID or fallback fingerprint is retained as a reviewable conflict, rather than aborting either preview. CSV commit binds the submitted batch version before financial persistence. Replace executes an immutable reversal plus replacement posting set; metadata merge performs a metadata-only CAS. Each path is owner-scoped and atomic with its audit/outbox records.
- Protected savings is a separate account class. When its dashboard visibility is disabled, its balance is omitted from the dashboard view model rather than merely hidden with CSS.
- Financial writes are online-only. The service worker caches static shell assets only; it does not cache financial payloads or queue writes.

## iPhone installation and notifications

In Safari, open Governor, select **Share**, then **Add to Home Screen**. iOS installation and notification behavior is browser/device dependent. Push permission must be granted explicitly; if it is denied, the product uses its in-app status surfaces. No notification or cooldown schedule is treated as a correctness dependency.

## Delivery limits

- Browser E2E remains a contract until a compatible already-installed Playwright headless shell and test Auth.js values are available; this project never downloads a browser implicitly.
- Vercel deployment still needs its production PostgreSQL and secrets configured, then authenticated production smoke checks. The deploy build runs Prisma generation and forward-only migrations, but never seeds production automatically.

Governor’s permanent MVP boundary is manual/read-only account data and no bank payment initiation. Do not enter bank credentials, PINs, or account numbers.

Deployment details and environment handling are in [VERCEL.md](VERCEL.md).
