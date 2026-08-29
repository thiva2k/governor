# Task 14 — Read-only bank provider and synchronization contracts

Base commit: `1247896` (accepted Tasks 01–13 except UI/PWA).

Work only in `/home/thiva/Apps/governor/.worktrees/task14-bank` on `feat/task14-bank`.

## Exact production scope

- `src/lib/bank/bank-provider.ts`
- `src/lib/bank/manual-provider.ts`
- `src/lib/bank/dedupe.ts`
- `src/lib/bank/sync-contract.ts`
- `src/lib/bank/provider-types.ts`

## Exact RED scope

- `tests/unit/bank/bank-provider.test.ts`
- `tests/unit/bank/dedupe.test.ts`
- `tests/unit/bank/sync-contract.test.ts`

## Provider boundary

- `BankDataProvider` is strictly read-only in MVP: `getAccounts`, `getBalance`, `getTransactions`, `refreshConnection`, and `disconnect`. It must not expose `createPayment`, `initiatePayment`, credential capture, or arbitrary provider requests.
- Define `PaymentInitiationPort` and `PaymentInitiationRequest` as explicit future-only types whose method returns `Promise<never>`. Export a clear `PaymentInitiationPortUnavailable` literal. Do not implement or inject this port into ManualProvider/sync/background contexts.
- `ManualProvider` is the only implementation. Construct it with a validated immutable authenticated owner context and trusted account/transaction snapshots; methods cannot cross that owner, mutate snapshots, or return secrets/provider metadata beyond the safe DTO.
- Account DTOs expose IDs, names, bank, type, exact two-decimal balance, three-letter currency, spending/savings/protected flags, and sync status only. Never expose full external account numbers, tokens, passwords, PINs, OTPs, card PINs, or connection secrets.
- Validate UUIDs, currency, exact decimal money, UTC timestamp/effective LocalDate separation, date ranges, account ownership, and supported MANUAL provider state. Malformed/cross-owner input fails closed.
- `refreshConnection` for MANUAL returns an explicit idempotent read-only refresh result; `disconnect` returns a versioned owner-scoped disconnect command/descriptor for BankConnection persistence but never deletes financial history.

## Transaction and dedupe contract

- Raw/normalized bank transaction DTO: provider transaction ID optional; trusted account/user/provider; UTC timestamp; local effective date; signed exact amount; LKR currency; normalized merchant/description; bounded plain JSON metadata with secret-key rejection.
- Primary dedupe identity, when present, is provider + account + normalized provider transaction ID. Otherwise use SHA-256 over an unambiguous canonical/length-prefixed encoding of account ID, effective date, signed exact amount, normalized merchant, and normalized description.
- Normalize text deterministically with Unicode NFKD, remove combining marks, lowercase `en-LK`, replace punctuation with spaces, collapse whitespace, and trim. Empty merchant/description are allowed only in the fallback tuple, never an entirely content-free transaction.
- Fallback fingerprint must match equivalent Unicode/punctuation/spacing input and must not collide merely because field separators appear inside values. Never use JS hash or floating point.
- Dedupe a batch with stable ordering by UTC timestamp, then primary/fallback key. An exact repeated key with identical canonical payload is a duplicate; the same key with different canonical financial data is a `CONFLICT`, not silently dropped. Cross-account/provider keys remain distinct.
- Sync output is read-only and returns normalized rows plus duplicate/conflict diagnostics. It creates no Transaction/Posting writes; Task 11 import/preview remains the explicit user-reviewed persistence path.

## Future providers and security

- Define provider identifiers/types for MANUAL and future NATIONS_TRUST/HNB/COMMERCIAL_BANK without implementing those adapters.
- Future connection contract is OAuth/API only. Add comments/types that tokens are server-side encrypted and redacted from logs; no screen scraping and no storage of banking passwords/PIN/OTP/card PIN.
- Reject metadata keys/values that appear to contain secrets and bound depth/size. Error/result DTOs must not echo raw metadata.

## TDD and verification

1. Read/follow `karpathy-guidelines` and `rtk-tdd`; use RTK for every supported shell command.
2. Commit all RED tests before production code. Cover interface absence of payment methods, owner isolation, immutability, date/money validation, primary/fallback precedence, Unicode/separator attacks, conflicts, stable order, metadata hygiene, and manual disconnect CAS.
3. Implement minimal GREEN; refactor only while green.
4. Run focused tests, full unit/integration suites, typecheck, lint, Prisma validate, and production webpack build.
5. Force-add `.superpowers/sdd/task-14-report.md` with RED/GREEN evidence, commands/results, risks, and commit IDs.
6. Separate RED, GREEN, and report commits; stage only Task 14 files.
7. Exact author/committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
8. Do not push or merge.

