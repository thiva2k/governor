# Task 10 — Merchant rules and deterministic categorization

Base commit: `f2d1437`.

Work only in `/home/thiva/Apps/governor/.worktrees/task10-merchant` on `feat/task10-merchant`.

## Exact production scope

- `src/lib/domain/merchant-rule.ts`
- `src/lib/app/transactions/categorize.ts`
- `src/lib/app/transactions/category-override.ts`
- `prisma/schema.prisma` only if an executable constraint/index is genuinely required
- `prisma/seed.ts` for the specified default merchant mappings

## Exact RED scope

- `tests/unit/app/transactions/merchant-rule.test.ts`
- `tests/unit/app/transactions/categorization-overrides.test.ts`
- `tests/integration/merchant-rules.test.ts`

## Required behavior

- Normalize merchant text deterministically: Unicode NFKD, remove combining marks, lowercase, replace punctuation with spaces, collapse whitespace, and trim. Empty normalized merchants/patterns fail closed.
- Match enabled owner-scoped rules only. Reject any cross-owner rule/category snapshot; a nullable category means an explicit uncategorized result.
- Precedence is EXACT, then CONTAINS, then REGEX. Within a match type sort by lower numeric priority, earlier `createdAt`, then lexicographically by UUID as a final stable tie-break. Input array order must never affect the result.
- EXACT compares normalized equality; CONTAINS compares normalized substring. Validate regex before use: source length at most 200 and reject constructs outside a conservative linear-time subset, including lookaround, backreferences, nested/repeated quantifiers, and invalid expressions. Compile once per evaluation, catch syntax errors, and fail closed. Do not add a native dependency merely for regex.
- A classification result must identify rule ID, category ID or null, match type, and confidence as an exact decimal string. Use deterministic confidence values by match type; do not use AI or probabilistic behavior.
- If no user rule matches, apply the deterministic fallback mappings: `Uber Eats` before `Uber`; `Uber One`, Apple, iCloud, OpenAI, ChatGPT, and Truecaller to Subscriptions. Fallback category IDs must come from a trusted owner-scoped category-key map supplied by the caller, never hard-coded UUIDs or category names masquerading as IDs.
- Manual overrides always outrank rules. An override command must validate owner, posting, target category ownership, expected posting version, and a non-empty reason; produce a persistence-ready TransactionPosting CAS (`categoryId`, `manuallyReviewed=true`, `manuallyReviewedAt`, `version+1`) plus complete AuditLog and OutboxEvent creates. No financial amount/direction/account mutation and no history deletion.
- Retrying the same override idempotency key must produce the same outbox key and persistence descriptor. When a trusted snapshot contains an identical persisted override outcome, it may return a documented deterministic replay with no new posting write, audit create, or outbox create before stale-version checks. A reused key with a different owner or payload, stale version without that replay, cross-owner record/category, malformed UUID/date/key, or already-equivalent reviewed classification fails closed or returns a documented deterministic NOOP without duplicate events.
- Seed rules must be explicit and ordered so Uber Eats cannot be swallowed by Uber: Uber→Transport; Uber Eats→Food Delivery; Uber One/Apple/iCloud/OpenAI/ChatGPT/Truecaller→Subscriptions. Seed reruns must preserve user-edited existing rules where the stable seed identity already exists.
- Add only schema-valid descriptors: use actual current model fields. Do not invent columns. Keep all money/financial postings untouched.

## TDD and verification

1. Read and follow `karpathy-guidelines` and `rtk-tdd`. Use RTK for supported shell commands.
2. Write all RED tests first and commit tests only, preserving actual failures.
3. Implement the smallest GREEN solution, then refactor only while green.
4. Run focused unit tests, full unit tests, integration test against disposable PostgreSQL when available, typecheck, lint, Prisma validate, and production webpack build.
5. Write and force-add `.superpowers/sdd/task-10-report.md` with RED/GREEN evidence, exact commands, results, residual risks, and commit IDs.
6. Separate RED, GREEN, and report commits. Stage only Task 10 files.
7. Author and committer must be exactly `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
8. Do not push and do not merge.
