# Governor Black Ledger Redesign Implementation Plan

**Status:** Implemented and locally verified

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Governor’s generic blue card UI with a production-quality, mobile-first monochrome financial control-room interface while preserving all financial, authentication, and persistence behavior.

**Architecture:** Keep the existing server-rendered routes, view models, forms, and actions. Establish one semantic monochrome token layer and one responsive CSS presentation layer, then make small markup changes only where hierarchy, navigation icons, authentication ownership, or accessibility requires them. Motion remains CSS-only and is disabled under reduced-motion preferences.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript 6, Tailwind CSS 4 import pipeline, Auth.js 5 beta, Vitest, Testing Library, CSS media queries, Next `ImageResponse`.

## Global Constraints

- Sol/main agent implements this plan inline; do not delegate the redesign.
- Use only `#000000`, `#0a0a0a`, `#ffffff`, `#a3a3a3`, `#737373`, `#2f2f2f`, `#0d0d0d`, and `#1a1a1a` in presentation tokens.
- Do not add gradients, tinted shadows, colored warning states, third-party animation packages, or third-party icon packages.
- Use native system sans and monospace stacks, tabular numerals, and a strict 4px spacing scale.
- Interactive targets remain at least 44px high; all focus states use a visible white outline.
- Preserve database models, financial calculations, OAuth provider, immutable GitHub account restriction, database-session strategy, route semantics, server-action inputs, and protected-savings privacy.
- Preserve iPhone safe-area behavior and all existing mobile collision safeguards at 320px.
- Do not download or install Playwright or a browser.
- Use RTK for shell/git/test output and commit every completed task as `thiva2k <178917250+thiva2k@users.noreply.github.com>`.

---

## File Structure

- `src/lib/theme/tokens.css`: canonical Black Ledger palette, shape, typography, spacing, and motion tokens.
- `src/app/globals.css`: shell, screen hierarchy, ledger rows, controls, navigation, motion, responsive rules, and reduced-motion behavior.
- `src/app/layout.tsx`: black viewport/PWA metadata and semantic application shell.
- `src/components/navigation/bottom-nav.tsx`: five-label navigation with local decorative SVG symbols and active-state semantics.
- `src/components/dashboard/dashboard-view.tsx`: authored dashboard reading order and instrument/ledger class hooks.
- `src/components/budgets/budget-card.tsx`: budget pressure and overage markup expressed without color.
- `src/components/navigation/add-sheet.tsx`: ledger-action links with directional marks.
- `src/app/(app)/more/page.tsx`: ledger-action links and install guidance.
- `src/components/pwa/install-banner.tsx`: install-sheet state and close animation semantics.
- `auth.ts`: custom Auth.js sign-in route registration only; existing provider/callback/session settings remain unchanged.
- `src/app/signin/page.tsx`: Governor-owned server-rendered sign-in screen.
- `src/app/signin/signin-form.tsx`: small client form/action boundary for GitHub sign-in and factual error copy.
- `src/lib/auth/proxy.ts`: public-route recognition and custom sign-in redirect.
- `src/app/icon.tsx`, `public/manifest.webmanifest`, `public/icons/*.png`: monochrome PWA identity.
- `tests/unit/theme/black-ledger-theme.test.ts`: token allowlist, legacy-color ban, shape, motion, and reduced-motion contract.
- `tests/unit/theme/mobile-layout.test.ts`: safe areas, target sizing, and 320px stacking invariants.
- `tests/components/navigation/bottom-nav.test.tsx`: SVG symbol and active-state contract.
- `tests/components/dashboard.test.tsx`: dashboard information hierarchy and hidden-savings honesty.
- `tests/components/auth/signin.test.tsx`: custom sign-in semantics and bounded error handling.
- `tests/unit/auth/auth-route.test.ts`, `tests/unit/auth/proxy.test.ts`: custom page configuration and redirect/public-path behavior.
- `tests/bootstrap/icon.test.ts`: monochrome icon response contract.

---

### Task 1: Lock the Black Ledger token and motion contract

**Files:**
- Create: `tests/unit/theme/black-ledger-theme.test.ts`
- Modify: `tests/unit/theme/light-theme.test.ts`
- Modify: `tests/unit/theme/dark-theme.test.ts`
- Modify: `tests/unit/theme/mobile-layout.test.ts`
- Modify: `src/lib/theme/tokens.css`

**Interfaces:**
- Consumes: existing semantic CSS variable names used by `src/app/globals.css`.
- Produces: `--background`, `--foreground`, `--surface-raised`, `--surface-strong`, `--muted-foreground`, `--quiet-foreground`, `--border`, `--border-strong`, `--input`, `--focus`, `--skeleton`, `--font-sans`, `--font-mono`, `--motion-fast`, `--motion-standard`, and `--motion-progress`.

- [ ] **Step 1: Write the failing palette and motion tests**

```ts
const allowedHex = new Set(["#000000", "#0a0a0a", "#ffffff", "#a3a3a3", "#737373", "#2f2f2f", "#0d0d0d", "#1a1a1a"]);
const values = [...source.matchAll(/#[0-9a-f]{6}/gi)].map(([value]) => value.toLowerCase());
expect(new Set(values)).toEqual(new Set(values.filter((value) => allowedHex.has(value))));
expect(source).toContain("color-scheme: dark");
expect(source).not.toContain("prefers-color-scheme: dark");
expect(source).toContain("--motion-standard: 320ms");
expect(source).toContain("--radius-control: 2px");
```

- [ ] **Step 2: Run the focused theme tests and verify RED**

Run: `/home/thiva/.local/bin/rtk test pnpm test:unit -- tests/unit/theme/black-ledger-theme.test.ts tests/unit/theme/light-theme.test.ts tests/unit/theme/dark-theme.test.ts tests/unit/theme/mobile-layout.test.ts`

Expected: FAIL because the current tokens include light-mode blue/cyan/amber/red values and large radii.

- [ ] **Step 3: Replace the token file with the exact monochrome contract**

```css
:root {
  color-scheme: dark;
  --background: #000000;
  --foreground: #ffffff;
  --card: #000000;
  --card-foreground: #ffffff;
  --surface-raised: #0a0a0a;
  --surface-strong: #ffffff;
  --surface-strong-foreground: #000000;
  --muted: #1a1a1a;
  --muted-foreground: #a3a3a3;
  --quiet-foreground: #737373;
  --border: #2f2f2f;
  --border-strong: #ffffff;
  --primary: #ffffff;
  --primary-foreground: #000000;
  --hero: #000000;
  --hero-border: #ffffff;
  --hero-foreground: #ffffff;
  --link: #ffffff;
  --focus: #ffffff;
  --notice: #ffffff;
  --notice-border: #ffffff;
  --notice-foreground: #000000;
  --input: #0d0d0d;
  --input-border: #2f2f2f;
  --priority: #ffffff;
  --attention: #ffffff;
  --skeleton: #1a1a1a;
  --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
  --font-mono: "SFMono-Regular", "SF Mono", ui-monospace, Menlo, Consolas, monospace;
  --radius-surface: 0;
  --radius-control: 2px;
  --radius-lg: 2px;
  --radius-md: 2px;
  --radius-sm: 2px;
  --motion-fast: 180ms;
  --motion-standard: 320ms;
  --motion-progress: 600ms;
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
}
```

- [ ] **Step 4: Run the focused tests and verify GREEN**

Run: `/home/thiva/.local/bin/rtk test pnpm test:unit -- tests/unit/theme/black-ledger-theme.test.ts tests/unit/theme/light-theme.test.ts tests/unit/theme/dark-theme.test.ts tests/unit/theme/mobile-layout.test.ts`

Expected: all focused theme tests pass.

- [ ] **Step 5: Commit the token contract**

```bash
git add src/lib/theme/tokens.css tests/unit/theme/black-ledger-theme.test.ts tests/unit/theme/light-theme.test.ts tests/unit/theme/dark-theme.test.ts tests/unit/theme/mobile-layout.test.ts
git -c user.name=thiva2k -c user.email=178917250+thiva2k@users.noreply.github.com commit -m "feat(ui): establish Black Ledger design tokens"
```

---

### Task 2: Rebuild the application shell and bottom navigation

**Files:**
- Modify: `src/app/globals.css`
- Modify: `src/app/layout.tsx`
- Modify: `src/components/navigation/bottom-nav.tsx`
- Modify: `tests/components/navigation/bottom-nav.test.tsx`
- Modify: `tests/unit/theme/mobile-layout.test.ts`

**Interfaces:**
- Consumes: Task 1 semantic tokens and `usePathname(): string`.
- Produces: `.app-shell`, `.screen-stack`, `.bottom-nav`, `.bottom-nav-item`, `.bottom-nav-symbol`, `.bottom-nav-label`, `.bottom-nav-add`, `.is-active`, `.screen-reveal`, and five stable navigation destinations.

- [ ] **Step 1: Write failing navigation and shell tests**

```tsx
expect(screen.getAllByTestId("nav-symbol")).toHaveLength(5);
expect(screen.getByRole("link", { name: "Goals" }).querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
expect(screen.getByRole("link", { name: "Goals" }).className).toContain("is-active");
```

Add structural CSS assertions for a 44px target, black safe-area canvas, active top indicator, `@keyframes screen-reveal`, and a reduced-motion rule that sets both `animation: none` and `transform: none`.

- [ ] **Step 2: Run the navigation/theme tests and verify RED**

Run: `/home/thiva/.local/bin/rtk test pnpm test:components -- tests/components/navigation/bottom-nav.test.tsx`

Run: `/home/thiva/.local/bin/rtk test pnpm test:unit -- tests/unit/theme/mobile-layout.test.ts tests/unit/theme/black-ledger-theme.test.ts`

Expected: FAIL because the navigation is text-only and the shell lacks Black Ledger motion rules.

- [ ] **Step 3: Implement five local inline SVG symbols**

Use a typed icon map with `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `strokeWidth={1.7}`, `aria-hidden="true"`, `data-testid="nav-symbol"`, and these geometries:

```tsx
const symbols = {
  home: <><path d="M4 10.5 12 4l8 6.5" /><path d="M6.5 9.5V20h11V9.5" /></>,
  transactions: <><path d="M4 7h14" /><path d="m15 4 3 3-3 3" /><path d="M20 17H6" /><path d="m9 14-3 3 3 3" /></>,
  add: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  goals: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 4v2M20 12h-2" /></>,
  more: <><circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1" fill="currentColor" stroke="none" /></>,
} as const;
```

Render each symbol above its visible label, keep Add’s `aria-label="Add transaction"`, and retain the dashboard alias for Home.

- [ ] **Step 4: Implement shell, navigation, and motion CSS**

Set the canvas to black through `html`, `body`, and safe areas; use `padding-inline: 16px` on phones; define a fixed safe-area-aware black navigation with a one-pixel top rule; make each target at least 48px; render Add as a 44px white circle with black symbol; add an active `::before` top indicator; animate screen entry by opacity and at most 8px; use press feedback of `scale(.98)`; and fully disable animation/transform/transition under reduced motion.

- [ ] **Step 5: Update viewport metadata**

```ts
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
  themeColor: "#000000",
};
```

Add `className="screen-reveal"` around route content without altering the existing service worker, banner, or navigation ownership.

- [ ] **Step 6: Run focused tests and verify GREEN**

Run the Task 2 component and unit commands again. Expected: all focused tests pass.

- [ ] **Step 7: Commit the shell and navigation**

```bash
git add src/app/globals.css src/app/layout.tsx src/components/navigation/bottom-nav.tsx tests/components/navigation/bottom-nav.test.tsx tests/unit/theme/mobile-layout.test.ts
git -c user.name=thiva2k -c user.email=178917250+thiva2k@users.noreply.github.com commit -m "feat(ui): rebuild the Governor app shell"
```

---

### Task 3: Author the dashboard and ledger component language

**Files:**
- Modify: `src/components/dashboard/dashboard-view.tsx`
- Modify: `src/components/budgets/budget-card.tsx`
- Modify: `src/components/navigation/add-sheet.tsx`
- Modify: `src/app/(app)/more/page.tsx`
- Modify: `src/app/globals.css`
- Modify: `tests/components/dashboard.test.tsx`
- Modify: `tests/components/budgets.test.tsx`
- Modify: `tests/components/add-sheet.test.tsx`

**Interfaces:**
- Consumes: unchanged `DashboardViewModel`, `BudgetCardData`, and route targets.
- Produces: `.dashboard-instrument`, `.instrument-value`, `.intervention-strip`, `.ledger-section`, `.ledger-row`, `.ledger-rule-strong`, `.retained-facts`, `.ledger-action`, `.direction-mark`, and accessible dashboard reading order.

- [ ] **Step 1: Write failing hierarchy tests**

```tsx
const safe = screen.getByRole("region", { name: "Safe to spend" });
expect(safe.className).toContain("dashboard-instrument");
expect(screen.getByText("MONEY YOU DIDN’T SPEND")).not.toBeNull();
expect(screen.getByRole("link", { name: "Pause an impulse purchase" }).className).toContain("impulse-action");
expect(screen.getByText("PRIORITY")).not.toBeNull();
```

Keep existing assertions proving the safe-to-spend value is derived, overage choices are factual, and hidden protected savings never expose a number.

- [ ] **Step 2: Run dashboard/budget/action tests and verify RED**

Run: `/home/thiva/.local/bin/rtk test pnpm test:components -- tests/components/dashboard.test.tsx tests/components/budgets.test.tsx tests/components/add-sheet.test.tsx`

Expected: FAIL because the authored instrument and ledger hooks do not exist.

- [ ] **Step 3: Recompose the dashboard without changing its model**

Use this order inside `.screen-stack.dashboard-stack`: operational header; `<section aria-label="Safe to spend" className="dashboard-instrument">`; conditional `.intervention-strip`; Exit Fund `.ledger-section`; Priority Budgets `.ledger-section`; `.retained-facts`; and `<Link className="primary-action impulse-action">Pause an impulse purchase</Link>`. Keep the existing `data`, `progress`, links, milestone text, empty states, and hidden-savings branch intact.

- [ ] **Step 4: Convert budget and action surfaces to ledger markup**

Change the priority label text to `PRIORITY`; add `ledger-rule-strong` for priority/exceeded rows; keep the four existing overage decision links; add `<span aria-hidden="true" className="direction-mark">↗</span>` to Add and More links; and keep all action names/details/routes unchanged.

- [ ] **Step 5: Implement the ledger CSS language**

Remove independent card fills/shadows from list rows. Use strong top rules for instruments and priority states, hairline bottom rules for rows, right-aligned mono financial values, a thin native progress track, a two-column retained-fact rule at wider phones, full stacking at `max-width: 28rem`, square outlined status stamps, and one-time staggered row entry using `nth-child` delays that reduced-motion disables.

- [ ] **Step 6: Run focused tests and verify GREEN**

Run the Task 3 component command again. Expected: all focused tests pass.

- [ ] **Step 7: Commit the dashboard and ledger system**

```bash
git add src/components/dashboard/dashboard-view.tsx src/components/budgets/budget-card.tsx src/components/navigation/add-sheet.tsx 'src/app/(app)/more/page.tsx' src/app/globals.css tests/components/dashboard.test.tsx tests/components/budgets.test.tsx tests/components/add-sheet.test.tsx
git -c user.name=thiva2k -c user.email=178917250+thiva2k@users.noreply.github.com commit -m "feat(ui): author the Black Ledger dashboard"
```

---

### Task 4: Apply the system to forms, lists, loading, errors, and the install sheet

**Files:**
- Modify: `src/app/globals.css`
- Modify: `src/components/pwa/install-banner.tsx`
- Modify: `src/app/(app)/loading.tsx`
- Modify: `src/app/(app)/error.tsx`
- Modify: `tests/components/pwa/install-banner.test.tsx`
- Modify: `tests/unit/theme/mobile-layout.test.ts`

**Interfaces:**
- Consumes: every existing shared class used by Transactions, Budgets, Impulse, Goals, Payday, Recurring, Check-in, Weekly Review, Accounts, and Settings.
- Produces: consistent ledger rows/forms across all screens and `.is-closing` install-banner state.

- [ ] **Step 1: Write failing install, control, and reduced-motion tests**

```tsx
await user.click(screen.getByRole("button", { name: "Dismiss" }));
expect(screen.getByRole("status", { name: "Install Governor" }).className).toContain("is-closing");
```

Assert CSS contains black inputs, 2px radii, white primary actions, outlined secondary actions, 44px minimum targets, full-width form-bearing rows, bounded skeleton animation, and reduced-motion removal of reveal/progress/banner transforms.

- [ ] **Step 2: Run install and mobile tests and verify RED**

Run: `/home/thiva/.local/bin/rtk test pnpm test:components -- tests/components/pwa/install-banner.test.tsx`

Run: `/home/thiva/.local/bin/rtk test pnpm test:unit -- tests/unit/theme/mobile-layout.test.ts tests/unit/theme/black-ledger-theme.test.ts`

Expected: FAIL because the install banner disappears immediately and the shared controls retain old card language.

- [ ] **Step 3: Add bounded install-sheet dismissal**

Add `const [closing, setClosing] = useState(false)`. On dismiss, set closing, persist the dismissal key immediately, then hide after 320ms. Render `className={\`install-banner${closing ? " is-closing" : ""}\`}`. Clear the timer in an effect cleanup. Keep iPhone Share guidance and browser install prompting unchanged.

- [ ] **Step 4: Finish shared secondary-screen CSS**

Restyle `.section-panel`, `.transaction-list`, `.recurring-list`, `.account-list`, `.compact-list`, `.review-totals`, `.category-totals`, `.action-list`, `.entry-form`, `.compact-form`, `.inline-form`, inputs, selects, textareas, buttons, empty/error states, loading skeletons, progress, status, and consequential options. Preserve the existing `:has(> form)` full-row safeguards and direct recurring-occurrence grid rules.

- [ ] **Step 5: Implement the black install sheet and bounded skeleton motion**

Use a white top rule, no radius except 2px controls, `transform: translateY(0)` on entry, `translateY(calc(100% + 24px))` on `.is-closing`, and a 320ms ease-out transition. Limit skeleton animation to three iterations and remove it entirely for reduced motion.

- [ ] **Step 6: Run all component tests and mobile/theme tests**

Run: `/home/thiva/.local/bin/rtk test pnpm test:components`

Run: `/home/thiva/.local/bin/rtk test pnpm test:unit -- tests/unit/theme`

Expected: all component tests and all theme tests pass.

- [ ] **Step 7: Commit the full-screen presentation pass**

```bash
git add src/app/globals.css src/components/pwa/install-banner.tsx 'src/app/(app)/loading.tsx' 'src/app/(app)/error.tsx' tests/components/pwa/install-banner.test.tsx tests/unit/theme/mobile-layout.test.ts
git -c user.name=thiva2k -c user.email=178917250+thiva2k@users.noreply.github.com commit -m "feat(ui): unify Governor ledger screens"
```

---

### Task 5: Own the sign-in experience without weakening Auth.js

**Files:**
- Modify: `auth.ts`
- Create: `src/app/signin/page.tsx`
- Create: `src/app/signin/signin-form.tsx`
- Modify: `src/lib/auth/proxy.ts`
- Create: `tests/components/auth/signin.test.tsx`
- Modify: `tests/unit/auth/auth-route.test.ts`
- Modify: `tests/unit/auth/proxy.test.ts`
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: Auth.js `pages.signIn`, client `signIn("github", { redirectTo })`, existing GitHub provider, database adapter/session, `isAllowedGithubAccount`, and `configuredGithubProviderAccountId`.
- Produces: public `/signin`, `SignInForm({ callbackUrl, error })`, and redirects from protected routes to `/signin?callbackUrl=...`.

- [ ] **Step 1: Fetch current Auth.js documentation through Context7**

Resolve the Auth.js/NextAuth library ID, then query the exact v5 concepts: custom `pages.signIn` configuration and client `signIn` callback/redirect options. Record only the API shape needed for this task in the implementation notes; do not alter provider or session semantics.

- [ ] **Step 2: Write failing custom-page and proxy tests**

```tsx
expect(screen.getByRole("heading", { name: "Your money. Under command." })).not.toBeNull();
expect(screen.getByRole("button", { name: "Continue with GitHub" })).not.toBeNull();
expect(screen.getByText("Only the configured Governor owner can continue.")).not.toBeNull();
```

Assert `pages: { signIn: "/signin" }`, `/signin` is public, unauthenticated financial routes redirect to `/signin`, raw Auth.js error/provider text is never rendered, and the immutable account callback/session/provider assertions remain unchanged.

- [ ] **Step 3: Run auth/component tests and verify RED**

Run: `/home/thiva/.local/bin/rtk test pnpm test:unit -- tests/unit/auth/auth-route.test.ts tests/unit/auth/proxy.test.ts`

Run: `/home/thiva/.local/bin/rtk test pnpm test:components -- tests/components/auth/signin.test.tsx`

Expected: FAIL because `/signin` and custom page registration do not exist.

- [ ] **Step 4: Register and implement the custom sign-in page**

Add only `pages: { signIn: "/signin" }` to the existing `NextAuth` config. The page validates `callbackUrl` as a same-origin relative path and falls back to `/dashboard`; maps any present `error` query to `Sign-in was not completed. Try again.`; and renders the Governor wordmark, `Your money. Under command.`, `Private financial control for one configured owner.`, `Only the configured Governor owner can continue.`, and a single GitHub action.

- [ ] **Step 5: Preserve callback URLs safely in the client action**

```tsx
"use client";
import { signIn } from "next-auth/react";

export function SignInForm({ callbackUrl, error }: { callbackUrl: string; error: string | null }) {
  return <form className="signin-form" onSubmit={(event) => {
    event.preventDefault();
    void signIn("github", { redirectTo: callbackUrl });
  }}>
    {error === null ? null : <p role="alert">{error}</p>}
    <button type="submit">Continue with GitHub</button>
  </form>;
}
```

- [ ] **Step 6: Update public-path and redirect behavior**

Make `pathname === "/signin"` public and change `protectedProxy` to create `/signin` while retaining the original full request URL in `callbackUrl`. Keep `/api/auth` public and all similarly prefixed non-auth APIs protected.

- [ ] **Step 7: Run focused tests and verify GREEN**

Run both Task 5 test commands again. Expected: all focused tests pass, including all pre-existing provider and owner-allowlist assertions.

- [ ] **Step 8: Commit custom authentication presentation**

```bash
git add auth.ts src/app/signin/page.tsx src/app/signin/signin-form.tsx src/lib/auth/proxy.ts src/app/globals.css tests/components/auth/signin.test.tsx tests/unit/auth/auth-route.test.ts tests/unit/auth/proxy.test.ts
git -c user.name=thiva2k -c user.email=178917250+thiva2k@users.noreply.github.com commit -m "feat(auth): add Governor-owned sign-in"
```

---

### Task 6: Finish monochrome PWA identity and production verification

**Files:**
- Modify: `src/app/icon.tsx`
- Modify: `src/app/layout.tsx`
- Modify: `public/manifest.webmanifest`
- Modify: `public/icons/icon-192.png`
- Modify: `public/icons/icon-512.png`
- Modify: `public/icons/apple-touch-icon.png`
- Modify: `tests/bootstrap/icon.test.ts`
- Modify: `tests/bootstrap/foundation.test.ts`
- Modify: `docs/superpowers/specs/2026-08-30-governor-black-ledger-redesign.md`

**Interfaces:**
- Consumes: Next metadata icon route, static PWA manifest/icon paths, existing service-worker caching.
- Produces: black theme/background metadata and black/white Governor mark at 32, 180, 192, and 512 pixels.

- [ ] **Step 1: Write failing identity tests**

Assert `src/app/icon.tsx` contains only `#000000` and `#ffffff`; the manifest has both `background_color` and `theme_color` equal to `#000000`; layout viewport uses `themeColor: "#000000"`; and the declared static icon files exist with expected dimensions.

- [ ] **Step 2: Run bootstrap tests and verify RED**

Run: `/home/thiva/.local/bin/rtk test pnpm test:unit -- tests/bootstrap/icon.test.ts tests/bootstrap/foundation.test.ts`

Expected: FAIL because current icon and manifest use blue/cream values.

- [ ] **Step 3: Implement the monochrome Governor mark**

Render a black field with a white `G` and two white ledger rules in `ImageResponse`. Generate the three static PNGs from the same geometric mark using the repository’s existing image tooling or a deterministic SVG-to-PNG utility already installed; do not add a dependency. Preserve `purpose: "any maskable"`.

- [ ] **Step 4: Run the complete verification matrix**

Run:

```bash
/home/thiva/.local/bin/rtk test pnpm test:unit
/home/thiva/.local/bin/rtk test pnpm test:components
/home/thiva/.local/bin/rtk test pnpm test:integration
/home/thiva/.local/bin/rtk proxy pnpm typecheck
/home/thiva/.local/bin/rtk proxy pnpm lint
/home/thiva/.local/bin/rtk proxy pnpm exec prisma validate
/home/thiva/.local/bin/rtk proxy pnpm build
/home/thiva/.local/bin/rtk git diff --check
```

Expected: every test suite passes, Prisma reports a valid schema, typecheck/lint/build exit zero, and `git diff --check` is clean. If the local Next build hits the known sandbox child-process restriction, use the Vercel production build as the authoritative build gate and record that exact distinction.

- [ ] **Step 5: Perform a manual design/accessibility audit**

Check 320px structural stacking from CSS and rendered component output; confirm no colored hex values or gradients exist under `src/app`, `src/components`, and `src/lib/theme`; confirm all five nav targets and form controls are at least 44px; confirm focus-visible and reduced-motion rules; confirm hidden Exit Fund values are absent; and confirm factual, non-shaming overage/error language.

- [ ] **Step 6: Record completion and commit the identity/verification result**

Change the spec status to `Implemented and verified` and append the passing gate counts plus the production commit SHA.

```bash
git add src/app/icon.tsx src/app/layout.tsx public/manifest.webmanifest public/icons/icon-192.png public/icons/icon-512.png public/icons/apple-touch-icon.png tests/bootstrap/icon.test.ts tests/bootstrap/foundation.test.ts docs/superpowers/specs/2026-08-30-governor-black-ledger-redesign.md
git -c user.name=thiva2k -c user.email=178917250+thiva2k@users.noreply.github.com commit -m "feat(pwa): finish Black Ledger identity"
```

- [ ] **Step 7: Integrate, push, deploy, and verify**

Fast-forward the root `main` branch to the verified feature branch, push `main` and `feat/governor-mvp`, wait for the Vercel production deployment, and verify the stable URL returns the expected auth redirect, `/signin` returns 200, `/manifest.webmanifest` returns 200 with a black theme, and `/icon` returns a PNG response. Do not print response bodies containing CSRF/session material.

- [ ] **Step 8: Owner iPhone check**

Ask the owner to open `https://governor-silk.vercel.app`, refresh/re-add the Home Screen app if iOS keeps the old cached icon, and confirm the dashboard at the device’s real viewport. Any collision or auth error discovered here becomes a focused follow-up, not a broad redesign.
