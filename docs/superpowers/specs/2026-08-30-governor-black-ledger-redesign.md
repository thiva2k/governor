# Governor — Black Ledger Redesign

**Date:** 2026-08-30  
**Status:** Implemented and locally verified  
**Owner:** thiva2k  
**Implementation:** Sol/main agent only

## 1. Purpose

Governor must look and behave like a private financial control instrument, not a generated dashboard template. The redesign replaces the current blue, rounded, card-heavy presentation with a dark-first monochrome system called **Black Ledger**.

The redesign changes presentation and interaction feedback only. Existing financial calculations, authorization, persistence, route behavior, form actions, audit records, and user-facing factual language remain intact unless a markup change is required for accessibility or visual hierarchy.

## 2. Visual Direction

Black Ledger is built from four ideas:

1. **Instrument, not lifestyle product.** Large financial figures, compact labels, precise alignment, and visible ledger rules carry the interface.
2. **Monochrome discipline.** True black, white, and neutral greys are the only visual colors. Meaning is conveyed with copy, border weight, fill inversion, and pattern—not hue.
3. **Editorial hierarchy.** The safe-to-spend number is the dominant fact; supporting facts read as ledger entries instead of equal stock cards.
4. **Motion with purpose.** Motion confirms navigation, hierarchy, progress, and press state. It never idles for decoration.

## 3. Design Tokens

### Color

- Canvas: `#000000`
- Raised surface: `#0a0a0a`
- Strong surface: `#ffffff`
- Primary text: `#ffffff`
- Inverted text: `#000000`
- Secondary text: `#a3a3a3`
- Quiet text: `#737373`
- Strong rule: `#ffffff`
- Standard rule: `#2f2f2f`
- Input surface: `#0d0d0d`
- Focus: `#ffffff`
- Skeleton: `#1a1a1a`

No blue, cyan, amber, red, gradients, tinted shadows, or theme-specific accent colors remain. Warnings use an explicit label, a double/strong rule, and inverted monochrome treatment.

### Shape

- Primary surfaces: `0` to `2px` radius
- Inputs and standard buttons: `2px` radius
- The Add control may be circular because its shape communicates a singular global action; no other pills are introduced.
- Shadows are removed. Depth comes from spacing, borders, and inversion.

### Typography

- UI and headings: native Apple/system sans stack to preserve iPhone rendering speed and privacy.
- Financial values, percentages, dates, statuses, and compact metadata: native monospace stack with tabular numerals.
- Page titles use compact display sizing and tight tracking.
- Eyebrows become quiet operational labels with wider tracking; they are not decorative badges.
- Body copy keeps a minimum readable line height of `1.45`.

### Spacing

Use a strict 4px scale. Phone layouts prioritize 12px, 16px, 24px, and 32px intervals. Dense ledger rows use rules and vertical rhythm instead of independent rounded containers.

## 4. Application Shell

### Header and canvas

- The black canvas extends through iPhone safe areas.
- Content width remains bounded on desktop but is edge-conscious on mobile.
- Each screen enters with one subtle opacity/vertical reveal; child content may use a short stagger based on document order.

### Bottom navigation

- Replace text-only navigation with five custom inline monochrome SVG symbols plus labels: Home, Transactions, Add, Goals, More.
- Inactive items use quiet grey; active items use white and a one-pixel top indicator.
- Add is a white circular control with a black plus, not a colored pill.
- Navigation remains fixed, safe-area aware, keyboard accessible, and at least 44px high.

### Install banner

- Render as a black sheet with a strong white top rule and clear text/actions.
- Enter from the bottom once; dismiss with a short downward transition.
- It must not resemble a colored toast.

## 5. Dashboard Hierarchy

The dashboard becomes a single information hierarchy instead of a uniform card grid.

1. **Operational heading** — Governor label and “Today’s position.”
2. **Safe to spend instrument** — full-width black field with a strong white rule, oversized mono value, and concise salary-horizon copy. This remains the largest number on the screen.
3. **Intervention strip** — inverted white/black treatment only when factual intervention text exists.
4. **Exit Fund ledger** — protected status, current/target values, thin progress track, milestone, and Review action in one structured section.
5. **Priority budgets** — vertically stacked ledger rows. Food Delivery priority is communicated by a `PRIORITY` label and stronger rule, never color.
6. **Retained facts** — Money avoided and Upcoming obligations appear as compact split facts, not equal rounded cards.
7. **Impulse control action** — a high-contrast white action near the thumb zone.

At 320px, all facts stack without collisions. At tablet/desktop widths, the safe-to-spend instrument spans the full composition while supporting ledgers can form intentional columns.

## 6. Secondary Screens

### Lists

Transactions, accounts, recurring obligations, goals, budgets, and payday cycles use ledger rows:

- transparent/black background;
- top or bottom hairline rules;
- description at left, mono value/status at right;
- forms and occurrence controls always span a full row;
- rows reveal on entry but do not animate continuously.

### Forms

- Labels are operational and compact.
- Inputs use black surfaces, grey rules, white text, and a white focus ring.
- Primary submit actions are white with black text.
- Secondary actions are black with a white/grey outline.
- Destructive or consequential options use explicit copy and stronger borders, not red.
- Radio/checkbox controls remain native-accessible with a monochrome accent.

### Progress and status

- Progress tracks animate once from zero to their persisted value when motion is allowed.
- Status chips become square, outlined operational stamps.
- Loading skeletons use a one-time/limited luminance sweep; no endless decorative shimmer when reduced motion is requested.

### Add and More

- Replace boxed action-card lists with large ledger links separated by rules.
- Each row gains a small directional mark; hierarchy comes from type size and spacing, not individual cards.

### Authentication

- Replace the generic Auth.js sign-in screen with a Governor-owned monochrome sign-in page.
- Keep GitHub OAuth and all existing identity restrictions unchanged.
- The page shows the Governor wordmark, one factual privacy statement, and one “Continue with GitHub” action.
- Auth errors use bounded factual copy without exposing raw provider details.

## 7. Motion System

Use CSS-first motion only; no animation dependency is added.

- Standard transition: `180ms` with an ease-out curve.
- Screen/section reveal: `320–420ms`, maximum 8px vertical travel.
- Press feedback: `scale(0.98)` or 1px translation for the pressed control only.
- Hover/focus: border/fill inversion and small directional translation where appropriate.
- Progress reveal: up to `600ms`, once per render.
- Bottom navigation active indicator: `200ms` opacity/transform.
- Install banner: `320ms` bottom-sheet transition.

`prefers-reduced-motion: reduce` disables transforms, smooth scrolling, stagger, and progress/reveal animation. Nothing important depends on animation to be understood.

## 8. Accessibility and Honesty

- Normal text contrast meets WCAG AA; primary text and controls target AAA on the black canvas.
- Every interactive target is at least 44px in one dimension.
- Keyboard focus is visible with a white outline and offset.
- Inline SVG icons are decorative when a visible label exists and otherwise receive an accessible name.
- Meaning never relies on color.
- Financial facts and intervention language remain factual and non-shaming.
- Hidden protected savings remain omitted; the redesign must not reintroduce their values through decorative labels or accessibility text.
- `aria-live`, status, loading, empty, error, disabled, and success behaviors remain intact.

## 9. PWA Identity

- Update browser/theme metadata to black.
- The Home Screen icon becomes a monochrome Governor mark: black field, white `G`/ledger geometry, no blue.
- Standalone safe-area behavior and service-worker caching remain unchanged.

## 10. Implementation Boundaries

### Expected files

- `src/lib/theme/tokens.css`
- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/components/navigation/bottom-nav.tsx`
- dashboard, budget, Add/More, install, loading, and form presentation components as required
- custom sign-in page and Auth.js page configuration
- manifest/icon metadata and monochrome identity assets/routes
- focused theme, component, auth, and mobile-layout tests

### Preserved behavior

- No database/schema changes
- No financial-calculation changes
- No changes to OAuth provider, immutable account allowlist, session strategy, or owner authorization
- No changes to action inputs, transaction semantics, cooldown policy, notification scheduling, or bank abstractions
- No third-party animation or icon package

## 11. Verification

The redesign is ready only when:

1. Theme tests prove the palette contains only black, white, and neutral greys and no legacy colored tokens.
2. Component tests cover navigation labels/current state, dashboard hierarchy, form states, install banner, and custom sign-in semantics.
3. Mobile layout safeguards pass at the structural 320px boundary; no dense row allows text/form collision.
4. Reduced-motion tests prove transforms/animations are disabled.
5. Unit, component, auth, typecheck, lint, Prisma validation, and production build gates pass.
6. No browser or Playwright package is downloaded.
7. The production deployment is checked on the stable Vercel URL, followed by an iPhone Home Screen refresh check by the owner.

## 12. Success Criteria

Within ten seconds, the owner can identify safe-to-spend, protected savings progress, category pressure, avoided spending, and upcoming obligations. The product reads as one authored financial instrument across every screen. It does not resemble a generic colored admin dashboard, and its motion feels deliberate rather than ornamental.

## 13. Implementation Record

- Black Ledger implementation commits: `f609466`, `09bc53b`, `b6f9375`, `404d45a`, `646f9aa`, `b31c596`.
- Unit verification: 257 passing tests across 52 files.
- Component verification: 25 passing tests across 11 files.
- TypeScript, ESLint, Prisma schema validation, whitespace validation, and the Next.js webpack production build pass.
- The default Turbopack build cannot bind its internal process port in the local sandbox, so the repository’s production webpack path is the authoritative local build gate.
- The PostgreSQL Auth.js persistence integration gate remains intentionally unrun because no disposable `AUTH_TEST_DATABASE_URL` is configured; the production database was not used as a test target.
