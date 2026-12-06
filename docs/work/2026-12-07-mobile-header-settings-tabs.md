# Mobile header bell + settings tabs fixes

**Date:** 2026-12-07
**Branch:** fix/mobile-header-settings-tabs
**Roadmap item:** Phase 5 — Polish

## Goal

Fix two mobile layout clips found in the logged-in sweep of the live PWA at 375px.

## Approach

Two small CSS-only changes. No new deps. No migration.

1. Header notification bell clip. The app header is a
   `grid-cols-[1fr_auto_1fr]`. On a phone the three tracks' min-content (mobile
   brand, month picker, bell) is wider than the viewport, so the right track
   pushes the bell about 13px past the right edge, where an ancestor
   `overflow-hidden` clips it. Fix: let the side tracks shrink with
   `minmax(0,1fr)`, add `min-w-0` to the left brand cells, and hide the "Tide"
   wordmark text below `sm` (the logo and the drawer still show the brand).

2. Settings tab strip. `TabsList` is a fixed `inline-flex` with
   `overflow-x: visible`, so "Danger zone" is clipped at 375px and the strip does
   not scroll. Fix at the call site: `w-full max-w-full justify-start
overflow-x-auto` on the list, so the tabs scroll sideways.

## Steps

- [x] Header grid tracks to `minmax(0,1fr)`; hide wordmark below `sm`; `min-w-0`
- [x] Settings `TabsList` to full-width scrollable
- [x] Verify both at 375px
- [x] lint, type-check

## Manual test steps

- [ ] Phone width, month-aware page (dashboard/transactions/budgets/summary):
      the bell is fully visible at the right edge, the month picker is intact.
- [ ] Phone width, settings: the tab strip scrolls sideways and "Danger zone"
      is reachable and fully readable.
- [ ] Desktop: header and settings tabs are unchanged.
- [ ] Width 640–767: the "Tide" wordmark returns in the header.

## Out of scope for this session

- The Summary/Chat AI failure on production (missing `TIDE_ANTHROPIC_API_KEY`
  Vercel env var) — config, not code.
- The transactions filter dropdowns that render with no visible label.

## What actually happened

- Could not run authenticated pages locally (no Supabase `.env.local` in the
  worktree). Verified both fixes against the live production DOM at 375px by
  injecting a stylesheet that replicates the Tailwind changes, because mutating
  the React-controlled DOM by inline style was reverted on re-render.
- Header: before the fix the bell right edge was 388 on a 375 viewport
  (13px clipped). After, the side tracks became 55.5px each, the bell right edge
  moved to 359 (16px inside the edge), and `header.scrollWidth` returned to 375.
  The month picker stayed full width.
- Settings: before, the list was `overflow-x: visible`, scrollWidth 377 ==
  clientWidth, not scrollable. After, `overflow-x: auto`, scrollable true, and a
  scroll to the end brought "Danger zone" fully into view (right edge 338).

## Files created / modified

- `src/app/(app)/layout.tsx` (header grid, min-w-0, wordmark hidden below sm)
- `src/components/settings/SettingsTabs.tsx` (TabsList scrollable)

## Deferred to next session

- `TIDE_ANTHROPIC_API_KEY` in Vercel so Summary and Chat work on production.
- Transactions filter dropdowns with no visible label — confirm it is only the
  empty default state.

## Status

- [x] Complete
