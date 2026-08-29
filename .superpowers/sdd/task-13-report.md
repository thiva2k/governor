# Task 13 report — notification delivery boundaries

## Commits

- RED tests: `311dcd7f98c003856e6072837737dadd3b3526d2` — `test(task13): define notification contracts`
- GREEN implementation: `3540d4dad8fb3b286c5fd4b37d3173319a1e426a` — `feat(task13): add notification delivery boundaries`

## RED evidence

The first focused unit run failed before production modules existed. It reported unresolved imports for `src/lib/domain/notification`, `src/lib/app/notifications/push-subscription`, and `src/lib/app/notifications/inapp-fallback`. This established executable notification/outbox, subscription/permission, fallback, and persistence contracts before implementation.

## GREEN scope

- Added strict notification intent validation, fixed factual types/copy inputs, routine-day limiting descriptors, lifecycle transitions, delivery retry/dead-letter handling, and transport-neutral outbox dispatch plans.
- Added browser-safe push permission and explicit-gesture subscription helpers. Subscription descriptors persist browser material only for storage and omit it from audit/no-op/error-facing data.
- Added deterministic in-app fallback cards, including failed/stale/dead-letter delivery fallback despite an active granted subscription.
- Added `Notification.routineKey` (nullable, unique) and `PushSubscription.version`, with forward-only migration `20260829_task13_notification_routine_key`.

## Verification evidence

- `pnpm exec prisma generate` — passed.
- `pnpm exec prisma validate` — passed.
- Focused unit notification suite — 131 tests passed (the configured unit suite runs all unit contracts).
- Focused notification persistence suite with disposable PostgreSQL 16 — 3 tests passed, proving routine uniqueness across differing idempotency keys, different-owner isolation, and stale state/version CAS rejection.
- `DATABASE_URL=... pnpm test:integration:db` — migrations applied, status current, idempotent seed ran twice, PostgreSQL schema gate passed.
- Full integration suite with `AUTH_TEST_DATABASE_URL` set to the disposable database — 11 passed, 1 intentionally skipped.
- `pnpm typecheck` — passed.
- `pnpm lint` — passed with 37 pre-existing/generated Prisma unused-disable warnings and no errors.
- `pnpm test:unit` — 20 files and 131 tests passed.
- `pnpm build` — Next.js 16.3.3 production build passed.

## Migration evidence

PostgreSQL 16 container `task13-postgres` received both the baseline migration and `20260829_task13_notification_routine_key`; `prisma migrate status` reported the schema current. The migration adds a partial unique index for non-null routine keys, preserving unlimited critical notifications (`NULL` routine key) while rejecting a second routine notification for the same owner/date.

## Residual risks

- These modules return persistence/CAS descriptors; repository transaction wiring and a provider/QStash adapter remain deliberately outside Task 13 scope.
- Browser callers must invoke `subscribeFromUserGesture` from an actual user interaction and use an active service worker; the helper intentionally does not access browser globals at module import.

## Reviewer-block correction

Additional RED/GREEN commits following reviewer feedback:

- `98946922d92c2fd8e2a4c636543844bef41d38e8` — RED coverage for strict persisted enums, terminal stale callbacks, type-specific payloads (including `Date` and `vapidPrivateKey`), two-phase claim/request/completion, and endpoint snapshots.
- `2db296bbde961ee6d82dfef52df79a01b54fddcf` — GREEN boundary hardening. Dispatch planning is claim-only; a transport request requires a separately trusted `PROCESSING` outbox snapshot and completion emits CAS descriptors for `DISPATCHED`/`SENT`. Subscription retries compare normalized endpoint identity and new devices use `existingForEndpoint: null`.
- `1198d04` / `cb20418` — RED/GREEN for rejecting class-instance payloads in addition to non-finite, deep, oversized, credential-bearing, and non-template payloads.

Correction verification reran against a fresh disposable PostgreSQL 16 database: migration deploy/status, double seed, database schema gate, full integration suite (11 passed, 1 skipped), Prisma validation, typecheck, lint (0 errors; generated warnings only), unit suite, and production build.

## Final CAS correction

- `b6d0440f7d58cf3bfefd1cdbabbd60b2fc74dc9d` — RED coverage for retry-managed `FAILED` stale callbacks and forged/max-attempt dispatch completion inputs.
- `60b295e4f1a5c9240d946e7e6675ecfdcbfde840` — GREEN completion guard. `FAILED` delivery/outbox states now return retry-managed noops for stale callbacks; only explicit retry/dead-letter transitions remain. Completion uses the same relational owner/aggregate/delivery/callback guard as dispatch, verifies request idempotency, notification expected state/version, and refuses `attempt >= maxAttempts`.

Final verification used a fresh PostgreSQL 16 container: migrations deployed and current, seed ran twice, Prisma validation and typecheck passed, lint had 0 errors (generated warnings only), 134 unit tests passed, integration had 11 passed/1 skipped, and the production build passed.
