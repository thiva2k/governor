# Governor agent instructions

## Documentation

Use Context7 MCP before relying on library, framework, SDK, API, CLI, or cloud-service behavior. Resolve the library ID first, then query one concept at a time. Prefer official primary documentation.

## Source of truth

- Design: `docs/superpowers/specs/2026-08-28-governor-mvp-design.md`
- Plan: `docs/superpowers/plans/2026-08-28-governor-mvp.md`
- Implement only the assigned task brief. Do not expand scope silently.

## Financial correctness

- Use decimal arithmetic; never use JavaScript floating-point arithmetic for money.
- Store API money values as two-decimal strings.
- Keep UTC instants, local calendar dates, and Asia/Colombo routine times distinct.
- Preserve the balanced-posting and safe-to-spend invariants from the design.
- Transfers are neither income nor expense.
- Do not clamp negative safe-to-spend values.
- Financial edits use reversals or compensating records; do not destroy audit history.

## Security

- Authorize the immutable GitHub numeric account ID, not the username.
- Enforce ownership centrally and again at mutation entry points.
- Never log secrets, OAuth tokens, OTPs, PINs, or full account numbers.
- No bank token persistence or payment initiation exists in the MVP.
- Financial writes are online-only and idempotent.
- Authenticated financial responses must not be cached by Next.js or the service worker.

## Development workflow

- Follow TDD: write and run a failing test, implement the minimum behavior, then rerun it.
- Run the task-specific tests plus proportional lint/type-check verification.
- Use `apply_patch` for hand-written file edits.
- Preserve unrelated work.
- Do not weaken tests to make them pass.
- Commit only after the assigned task passes its required checks.
- Use atomic conventional commits.
- Repository-local Git identity must remain:
  - name: `thiva2k`
  - email: `178917250+thiva2k@users.noreply.github.com`

## Completion

Do not claim a task or project is complete without fresh command output proving its required tests and checks pass.


<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

@RTK.md
