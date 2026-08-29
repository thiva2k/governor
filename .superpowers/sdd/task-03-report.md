# Task 03 implementation report

## Outcome

Implemented the PostgreSQL/Prisma persistence contract, initial migration, deterministic local seed, and schema smoke coverage.

## Context7 decisions

- Resolved **Prisma ORM** to `/prisma/web`, selected for its high-reputation official Prisma documentation.
- Prisma 7 maps UUIDs through `String @db.Uuid`, money through `Decimal @db.Decimal(14, 2)`, native dates through `DateTime @db.Date`, and UTC event instants through `DateTime @db.Timestamptz(3)`.
- Prisma Migrate does not represent `CHECK` constraints; generated initial SQL was therefore customized with PostgreSQL checks and partial unique indexes.
- Prisma 7 seed configuration belongs under `migrations.seed` in `prisma.config.ts`; PrismaClient uses the `@prisma/adapter-pg` `PrismaPg` driver adapter and `tsx` runs the TypeScript seed.
- Auth.js documentation requires `User`, account, session, and verification-token persistence. Financial `Account` is retained as the canonical SQL `Account` table; Auth account persistence is `AuthAccount`, avoiding a semantic name collision. Task 04 must use an adapter mapping to `authAccount` rather than assuming PrismaAdapter's default `account` delegate.

## Files changed

- `prisma/schema.prisma`: core financial, workflow, notification/outbox, import, bank, audit, push, and Auth.js persistence models; UUID IDs; owner-scoped indexes; state enums.
- `prisma/migrations/20260828_init_governor_mvp/migration.sql`: generated PostgreSQL initial DDL plus authoritative custom checks and active-spending/protected-savings partial unique indexes.
- `prisma/seed.ts`: deterministic/idempotent editable defaults and samples; no credentials, tokens, account numbers, or GitHub identity secrets.
- `prisma.config.ts`, `package.json`, `pnpm-lock.yaml`: Prisma 7 seed command and minimal `@prisma/adapter-pg`, `pg`, and `tsx` dependencies.
- `tests/integration/schema-smoke.test.ts`: offline contract coverage.

## TDD evidence

- RED: `rtk pnpm test:integration tests/integration/schema-smoke.test.ts` failed before implementation because `prisma/migrations/20260828_init_governor_mvp/migration.sql` did not exist.
- GREEN: focused schema smoke passed with 5/5 tests after schema, migration, and seed implementation.

## Migration and seed notes

- `migration.sql` was produced using `prisma migrate diff --from-empty --to-schema ... --script` against a loopback-only placeholder URL; it did not connect to a database. Custom SQL adds money/date/version/attempt/confidence/regex bound checks and two partial unique indexes.
- Seed uses fixed non-secret UUID fixtures and `upsert`; it sets LKR/Asia-Colombo defaults, accounts, budgets/categories, Koko disabled at 2,700, aunt obligation 5,000, milestones, cooldown rules, and sample postings. Uber Eats 29,248.10 is greater than Uber 16,811.02 and is associated with Food Delivery.

## Checks

- PASS `rtk pnpm exec prisma validate`
- PASS `DATABASE_URL=postgresql://governor:governor@127.0.0.1:5432/governor rtk pnpm exec prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script`
- PASS `rtk pnpm test:integration tests/integration/schema-smoke.test.ts` (5 tests)
- PASS `rtk pnpm test:unit` (20 tests)
- PASS `rtk pnpm typecheck`
- PASS `rtk pnpm lint` (exit zero; Prisma-generated ignored files produce 37 pre-existing/generated warnings, no errors)
- NOT RUN `prisma migrate dev` / `prisma migrate status`: no disposable PostgreSQL database is configured. No claim is made that these DB-dependent checks passed.

## Commit and author

- `e847443189c1f6ca96a7f209ffc1263ed6f7e65b` (`feat: add governor persistence contract`); author verified as `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

## Concerns

- The financial core owns the canonical `Account` table, so Task 04 needs the intentional `AuthAccount` adapter mapping described above.
- Live migration and seed verification now uses the disposable PostgreSQL 16 test container; no production database was contacted.

## Review-fix follow-up

### Changes

- Added `prisma/migrations/migration_lock.toml` with the PostgreSQL provider.
- Added nonnegative CAS `version` fields and migration checks to transition-bearing `UserSettings` (emergency mode), `FinancialAccount`, `Transaction`, `TransactionPosting`, `RecurringOccurrence`, `ImpulsePurchase`, `SavingsGoal`, `SavingsMilestone`, `Notification`, `NotificationDelivery`, `OutboxEvent`, `BankConnection`, `ImportBatch`, `ImportRow`, and `PaydayCycle`.
- Made default categories stable-ID upserts and seeded a balancing CREDIT posting to an `Expense clearing ledger` for every expense header. The spending balance is the seeded income less the sample expenses.
- Added `tests/integration/schema-postgres.ts` and `test:integration:db`; CI now provisions PostgreSQL 16 and runs deploy/status, seed twice, and live assertions.

### RED / GREEN evidence

- RED: before the live integration gate could run in the sandbox, `rtk pnpm exec tsx tests/integration/schema-postgres.ts` failed with `EPERM` opening tsx's IPC pipe. This was an execution-sandbox failure, not a passing test; it was rerun through the approved localhost test-container path.
- GREEN: `DATABASE_URL=<controller-provided test URL> rtk pnpm test:integration:db` applied `20260828_init_governor_mvp`, reported `Database schema is up to date`, ran `prisma db seed` twice, and the live assertion script exited 0.
- GREEN: `DATABASE_URL=<controller-provided test URL> rtk pnpm exec tsx tests/integration/schema-postgres.ts` exited 0, proving defaults, partial indexes, partial-unique rejection, negative-version rejection, and zero signed balance per seeded transaction.
- GREEN: `rtk pnpm test:integration tests/integration/schema-smoke.test.ts` covers the added transition-version contract in addition to the original offline schema/seed checks.

### Review-fix commands

- `DATABASE_URL=<controller-provided test URL> rtk pnpm test:integration:db` — PASS (migration deploy/status, seed twice, live database gate).
- `rtk pnpm exec prisma validate` — PASS.
- `DATABASE_URL=<controller-provided test URL> rtk pnpm exec tsx tests/integration/schema-postgres.ts` — PASS.

### Remaining Task 04 obligation

`AuthAccount` deliberately remains separate from the financial SQL `Account`; Task 04 needs a custom Auth.js adapter mapping and an integration test for that mapping.

### Editable category seed regression fix

- RED: `DATABASE_URL=<controller-provided test URL> rtk pnpm exec tsx tests/integration/schema-postgres.ts` renamed the stable Food Delivery category, reran `prisma db seed`, and failed because the old `update: { name, kind }` restored `Food Delivery`.
- GREEN: the category stable-ID upsert now uses `update: {}`. The same live script exited successfully after editing the name and kind, rerunning the seed, and asserting that the edited category and the pre-existing budget's `categoryId` were retained.
- PASS: `rtk pnpm test:integration tests/integration/schema-smoke.test.ts` (6 tests), `rtk pnpm lint` (warnings only), and `rtk pnpm typecheck`.
