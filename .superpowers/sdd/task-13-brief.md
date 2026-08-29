# Task 13 — Notification intent, outbox delivery, Web Push subscription, and fallback

Base commit: `631ef70` (accepted Tasks 01–09).

Work only in `/home/thiva/Apps/governor/.worktrees/task13-notifications` on `feat/task13-notifications`.

## Exact production scope

- `src/lib/domain/notification.ts`
- `src/lib/app/notifications/notification-service.ts`
- `src/lib/app/notifications/outbox-dispatcher.ts`
- `src/lib/app/notifications/push-subscription.ts`
- `src/lib/app/notifications/push-permission.ts`
- `src/lib/app/notifications/inapp-fallback.ts`
- `prisma/schema.prisma` and one forward-only migration only if a narrowly required notification/subscription constraint cannot be expressed with the current schema

## Exact RED scope

- `tests/unit/notifications/notification-outbox.test.ts`
- `tests/unit/notifications/push-subscription.test.ts`
- `tests/unit/notifications/inapp-fallback.test.ts`
- `tests/integration/notifications/notification-persistence.test.ts`

## Notification intent rules

- Validate untrusted identifiers, types, UTC due instants, local dates, versions, idempotency keys, and bounded JSON-safe payloads. Never accept passwords/tokens/account numbers in notification payload or log descriptors.
- Required product types are PAYDAY, MORNING, EVENING, BUDGET_WARNING, IMPULSE_COMPLETE, and SAVINGS_MILESTONE. Copy is factual and fixed by type; caller-provided shame/motivational text must not bypass the templates.
- Routine notifications are MORNING and EVENING. Enforce at most one routine intent per owner/local date from a separately trusted owner-scoped snapshot and database-safe idempotency. Critical threshold/milestone/impulse-complete intents are exempt. Retry of the same intent is deterministic and produces no duplicate records/events.
- Create a schema-executable Notification create plus complete AuditLog/OutboxEvent creates. Store UTC instants and local dates separately. Creation starts `UNSCHEDULED`, scheduling moves it to `SCHEDULED`; all changes use expected owner/state/version CAS with version+1.

## State machines and dispatch

- Notification lifecycle: `UNSCHEDULED -> SCHEDULED -> ENQUEUED -> SENT`; valid failure exits are `STALE`, `FAILED`, or `CANCELLED` where appropriate. Terminal states reject transitions.
- Delivery lifecycle: `PENDING -> SENT | STALE | FAILED | DEAD_LETTER`. Increment attempt/version only through expected-state/version CAS. Retry FAILED only while `attempt < maxAttempts`; once exhausted, move exactly once to DEAD_LETTER and expose a factual in-app operational marker.
- Outbox lifecycle: `PENDING -> PROCESSING -> DISPATCHED | STALE | FAILED | DEAD_LETTER`. Claim work atomically with expected state/version; never send from an unclaimed event. Replays after dispatch are deterministic NOOPs.
- A scheduled callback carries expected notification state/version and idempotency key. If current trusted aggregate state/version no longer matches, mark the delivery/outbox stale without mutating the notification aggregate or sending. Stale QStash/provider callbacks are expected idempotent outcomes.
- Dispatcher returns a transport-neutral delivery request. No network call occurs inside domain logic. It must not expose subscription auth/p256dh keys in audit, outbox, fallback, or errors.

## Web Push and permission behavior

- Current platform contract: Push API requires an active service worker; subscribe only after an explicit user gesture, with `userVisibleOnly: true` and the public application-server key. Permission/request code must be client-only and must not execute at module import.
- Model permission states `unsupported`, `prompt`, `granted`, and `denied`. Detect secure context, service worker, Notification, and PushManager support. Never repeatedly prompt after denial. On iPhone, treat push as available only through the installed/Home Screen PWA when platform support reports it; the Safari-tab experience must retain in-app fallback.
- Parse a browser PushSubscription into endpoint, p256dh, and auth fields. Require HTTPS endpoint, bounded lengths, valid URL/base64url keys, and owner-scoped upsert. An endpoint already owned by another user fails closed. Retry by the same owner returns a versioned/no-op descriptor rather than duplicate data.
- Unsubscribe/delete is owner-scoped, explicit, audited, and non-financial. VAPID private keys or provider credentials are server-only and never enter these DTOs.

## In-app fallback

- Permission denied/unsupported, missing subscription, failed/dead-letter delivery, or stale external delivery may surface an in-app notification card from the stored Notification payload. Do not discard the notification intent merely because push is unavailable.
- Cards use deterministic factual title/body/action mapping, priority, local-date context, and read/dismiss identifiers. No shame copy or generic quotes. Routine-card limiting follows the same one-per-local-date rule.
- `granted` plus an active subscription does not hide a fallback that represents a failed/dead-letter external delivery.

## TDD and verification

1. Read/follow `karpathy-guidelines` and `rtk-tdd`; use RTK for every supported shell command.
2. Commit all RED tests first with real failures. Cover every state matrix, terminal/stale/version/owner/retry edge, routine cap, payload hygiene, permission feature detection, endpoint takeover, and fallback conditions.
3. Implement minimum GREEN, then refactor only while green.
4. If schema changes, generate Prisma client, add a forward-only migration, and validate/deploy on disposable PostgreSQL 16. Integration must prove uniqueness/CAS constraints and owner isolation.
5. Run focused tests, full unit/integration suites, typecheck, lint, Prisma validation, and production webpack build.
6. Force-add `.superpowers/sdd/task-13-report.md` with RED/GREEN evidence, command results, migration evidence, residual risks, and commit IDs.
7. Separate RED, GREEN, and report commits. Stage only Task 13 files.
8. Exact author/committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
9. Do not push or merge.

## Documentation basis

- Current MDN Push API guidance: active service worker, `PushManager.subscribe()` in response to a user gesture, `userVisibleOnly: true`, and notification display from the service worker.
- Current MDN installability guidance: installed PWA behavior varies by browser/platform; iOS/iPadOS 16.4+ supports installation through the Share menu. The app must always retain an in-app fallback.

