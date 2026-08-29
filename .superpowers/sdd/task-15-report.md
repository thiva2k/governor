# Task 15 report — PWA shell and safe offline baseline

## Security correction (2026-08-29)

- RED commit: `cfee79a` — `test(task15): cover worker fetch and push bounds`. The new CSP assertion failed because `connect-src 'none'` prevented the worker's same-origin `fetch()` calls; the behavioral worker harness showed oversized push `url` and `icon` values reached notification output.
- GREEN commit: `f48ec18` — `fix(task15): permit worker fetches and bound push routes`. The `/sw.js` CSP now uses `connect-src 'self'` while retaining its self-only script/default directives, `object-src 'none'`, `base-uri 'none'`, and no-store response policy. Push route values are rejected above 512 characters and icon values above 256 characters before any `URL` parsing. Invalid, external, or oversized routes fall back to `/`; invalid icons fall back to the Governor 192px icon.
- Fresh correction gates:
  - focused policy test — 5 passed;
  - focused PWA components — 3 passed;
  - full unit suite — 20 files, 133 tests passed;
  - full component suite — 3 files, 3 tests passed;
  - TypeScript — no errors;
  - ESLint — 0 errors, 37 generated-Prisma warnings;
  - Prisma schema validation — valid.

## Scope delivered

- Added install metadata, final RGB PNG icons, Apple touch icon, and the supplied full-bleed `governor-master-v2.png` as the auditable source asset.
- Deliberately excluded the superseded pre-rounded `governor-master.png`.
- Added an iPhone-safe-area-aware shell with an always-reachable five-item navigation and labelled Add action.
- Added a client-only service-worker registrar and platform-accurate install UI. iOS/iPadOS browser mode says `Share → Add to Home Screen`; only browsers that emit `beforeinstallprompt` receive an install button. Standalone mode hides the banner; dismissal can be revisited with `?install-help=1`.
- Added a versioned, static-shell-only service worker. It precaches only the manifest, final icons, and offline page; runtime caching is restricted to same-origin immutable `/_next/static/` GET script/style/font/image assets. It never caches navigation, RSC, authenticated content, `/api/`, non-GET traffic, or `no-store`/`private` responses. No background sync or mutation replay exists.
- Added restrictive Vercel headers for the worker plus global anti-sniffing, frame, and referrer headers.

## Documentation basis

- Local package target is Next.js `16.3.3`; no local package documentation copy was installed in the worktree. Current Context7 Next.js documentation (official `/vercel/next.js/v16.2.9`) was consulted for `Metadata`/`Viewport`, `appleWebApp`, manifest metadata, `viewportFit`, and service-worker no-store/CSP headers. It supports the root worker registration with `updateViaCache: "none"` used here.
- MDN consulted on 2026-08-29: [ServiceWorkerContainer.register](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register) confirms root scope and `updateViaCache: "none"`; [Trigger installation from your PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt) informs the explicit, browser-dependent install affordance.

## TDD evidence

- RED commit: `52f7f1a` — `test(task15): add failing PWA shell contracts`.
  - Before implementation, the focused service-worker policy test failed because `public/sw.js` did not exist; all three component suites failed because their production component imports did not exist.
- GREEN commit: `465a936` — `feat(task15): add secure iPhone PWA shell`.
  - Focused verification after implementation:
    - `rtk vitest run --config vitest.config.ts tests/unit/pwa/service-worker-policy.test.ts` — 3 passed.
    - `rtk vitest run --config vitest.components.config.ts tests/components/pwa/service-worker.test.tsx tests/components/pwa/install-banner.test.tsx tests/components/navigation/bottom-nav.test.tsx` — 3 passed.

## Final verification

- `rtk pnpm test:unit` — originally 20 files, 131 tests passed; correction rerun: 20 files, 133 tests passed.
- `rtk pnpm test:components` — 3 files, 3 tests passed.
- `rtk tsc --noEmit` — no errors.
- `rtk lint .` — 0 errors; 37 pre-existing/generated-Prisma warnings.
- `rtk npx prisma validate` — schema valid.
- `rtk next build --webpack` — success, 0 errors and 0 warnings.
- `rtk json public/manifest.webmanifest` — valid JSON with standalone portrait configuration and both `any maskable` icons.
- `file public/icons/{apple-touch-icon,icon-192,icon-512}.png` — 180x180, 192x192, and 512x512 respectively; all 8-bit RGB (no alpha).
- Service-worker cache policy contract tests above verify the intended cache, purge, and same-origin notification-route constraints.

## E2E and device evidence

- The PWA shell Playwright test was discovered with one `mobile-chrome` test at Pixel 5 dimensions (393x851) and uses the app manifest, five-item navigation, labelled Add action, and mobile viewport assertions.
- It could not execute because the already-configured Playwright Chromium headless-shell executable is absent at `/home/thiva/.cache/ms-playwright/chromium_headless_shell-1234/...`. No browser was downloaded, per the task constraint. The controller must run this E2E test with an available browser and perform the physical iPhone install/safe-area check.

## Icon provenance and residual risks

- The Task 15 brief supplied the finished icon assets but no generation prompt. I preserved `governor-master-v2.png` and its supplied 180/192/512 RGB derivatives; no prompt has been invented or recorded.
- Residual risk is limited to browser/device execution: real iPhone Safari install UI, service-worker lifecycle, and the 390x844 visual layout require controller-provided browser/device verification. Financial data remains deliberately unavailable offline and no write queue exists.
