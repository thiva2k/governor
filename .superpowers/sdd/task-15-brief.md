# Task 15 — Installable iPhone-first PWA shell and safe offline baseline

Base commit: `ed6b18d` (accepted Tasks 01–10).

Work only in `/home/thiva/Apps/governor/.worktrees/task15-pwa` on `feat/task15-pwa`.

The final full-bleed Governor icon master is already at `public/icons/governor-master-v2.png`; derived 180, 192, and 512px PNGs are present. Do not use or commit the superseded pre-rounded `governor-master.png`.

## Exact production scope

- `public/manifest.webmanifest`
- `public/sw.js`
- `public/offline.html`
- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `public/icons/apple-touch-icon.png`
- `src/components/pwa/service-worker-registrar.tsx`
- `src/components/pwa/install-banner.tsx`
- `src/components/navigation/bottom-nav.tsx`
- `src/app/layout.tsx`
- `src/app/globals.css`
- `vercel.json`
- keep `public/icons/governor-master-v2.png` only if useful as an auditable source asset; exclude the superseded master

## Exact RED scope

- `tests/components/pwa/service-worker.test.tsx`
- `tests/components/pwa/install-banner.test.tsx`
- `tests/components/navigation/bottom-nav.test.tsx`
- `tests/unit/pwa/service-worker-policy.test.ts`
- `tests/e2e/pwa/pwa-shell.spec.ts`

## Manifest, iPhone, and layout behavior

- Provide valid Governor metadata: name/short name, `/` start URL and scope, `standalone` display, portrait-primary orientation, navy background/theme, description, 192/512 `any maskable` icons, and an Apple touch icon. Next layout exports current `Metadata`/`Viewport` shapes and `appleWebApp` standalone metadata.
- The mobile shell respects `viewport-fit=cover`, safe-area insets, large tap targets, dark/light theme colors, and an always-reachable five-item bottom navigation: Home, Transactions, Add, Goals, More. Add is visually prominent and has an accessible label.
- Install UX is factual and platform-aware. On iOS/iPadOS browser mode, explain `Share → Add to Home Screen`; do not claim a programmatic install prompt exists. On browsers with `beforeinstallprompt`, show an explicit user-triggered install action. Hide the banner in standalone mode and remember a dismissal without permanently blocking Settings/help access.
- Feature detection must not access browser globals during server rendering or module import. Treat `display-mode: standalone` and iOS `navigator.standalone` carefully. No generic motivational copy.

## Service worker safety contract

- Register `/sw.js` client-side only after mount, with scope `/` and update-via-cache disabled. Registration failure is nonfatal and surfaces a factual status only in development/diagnostics; do not log financial payloads.
- Use a versioned cache name. Precache only manifest, final icons, and `offline.html`. Runtime-cache only immutable same-origin `/_next/static/` GET assets with safe destinations (script/style/font/image). Never cache navigation HTML, RSC/flight responses, authenticated pages, `/api/`, Auth.js, Server Actions, transaction/import endpoints, non-GET requests, or responses with `Cache-Control: no-store/private`.
- Never implement Background Sync or queue/replay writes. Governor financial mutations are online-only.
- For failed navigation while offline, return the static `offline.html`, which clearly says current financial data requires a connection and no changes were queued. It contains no cached balances or user data.
- On activate, delete older Governor caches. Accept a narrowly named same-origin `GOVERNOR_PURGE_CACHES` message for logout and delete Governor caches. Do not expose a broad arbitrary-cache deletion primitive.
- Push handler accepts only bounded JSON title/body/url/icon fields, uses the Governor icon defaults, and shows a notification. Notification clicks may open/focus only a same-origin relative route; reject external/open-redirect URLs.

## Vercel/security headers

- Configure `vercel.json` headers for global `X-Content-Type-Options`, `X-Frame-Options`, and strict referrer policy. `/sw.js` must be JavaScript, `no-cache, no-store, must-revalidate`, and have a restrictive worker CSP.
- Do not add secrets or VAPID private keys to public files. Only future `NEXT_PUBLIC_VAPID_PUBLIC_KEY` may reach the browser.

## TDD and verification

1. Read/follow `karpathy-guidelines`, `rtk-tdd`, and current local Next.js agent docs; use RTK for every supported shell command.
2. Commit all RED tests first. Preserve actual failures.
3. Implement minimum GREEN and refactor only while green.
4. Run focused unit/component tests, full unit/component suites, typecheck, lint, Prisma validate, and production webpack build.
5. Run the PWA E2E test with an already available browser only. Do not download Playwright/browser binaries without controller approval; report an environment-only missing executable and let the controller provide browser verification.
6. Verify manifest JSON, PNG dimensions/no alpha, service-worker/cache policy, and mobile 390x844 shell behavior.
7. Force-add `.superpowers/sdd/task-15-report.md` with RED/GREEN evidence, current Next.js/MDN basis, commands/results, icon source prompt note, and residual risks.
8. Separate RED, GREEN, and report commits; stage only Task 15 files.
9. Exact author/committer: `thiva2k <178917250+thiva2k@users.noreply.github.com>`.
10. Do not push or merge.

## Current documentation basis

- Next.js App Router supports manifest metadata and `Metadata`/`Viewport` exports; Apple standalone metadata is provided through `appleWebApp`.
- Current Next.js PWA guidance serves `/sw.js` with `no-store` and restrictive security headers, registers with `updateViaCache: "none"`, and requires service-worker/PushManager feature detection.
- Current MDN guidance requires an active service worker and user gesture for push subscription; PWA install affordances vary by platform, so Governor retains explicit iOS Share-menu guidance.

