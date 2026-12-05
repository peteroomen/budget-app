# PWA install + mobile sweep

**Date:** 2026-12-06
**Branch:** feature/pwa-install
**Roadmap item:** Phase 5 — Polish

## Goal

Make Tide installable on Android (and iOS home screen) as a PWA, with a web
manifest, icons, theme colour and a minimal offline-safe service worker. Then
sweep the UI at phone widths and fix any mobile issues found.

## Approach

- No new dependencies. Use Next's `app/manifest.ts` metadata-file convention and
  the `app/apple-icon.png` convention — not `next-pwa`.
- Icons come from the existing brand mark (`src/app/icon.svg`), rasterised with
  `rsvg-convert`: 192, 512 (`any`) and a full-bleed 512 (`maskable`).
- Service worker is deliberately conservative for a financial app: cache-first
  only for immutable `/_next/static/`, network-first for navigations with a
  static `/offline.html` fallback. No caching of authenticated pages or data.
- The Supabase middleware redirects unauthenticated requests to `/login`. The
  manifest, `sw.js` and `offline.html` are fetched without a session, so exclude
  them from the middleware matcher or they return login HTML.
- Register the service worker in production only, from a tiny client component.

## Steps

- [x] Generate icons (192, 512, maskable 512, apple 180)
- [x] `src/app/manifest.ts`
- [x] `public/sw.js` + `public/offline.html`
- [x] `src/components/pwa/ServiceWorkerRegister.tsx`
- [x] Wire layout: viewport `themeColor`, `appleWebApp`, mount SW register
- [x] Exclude manifest/sw/offline from the middleware matcher
- [x] Mobile sweep at 375px, fix issues
- [x] lint, type-check, test, build

## Manual test steps

- [ ] Build and serve; load on Android Chrome — the install prompt appears and
      the installed app opens standalone with the Tide icon.
- [ ] Manifest resolves (`/manifest.webmanifest` returns JSON, not login HTML)
      while logged out.
- [ ] `/sw.js` registers (DevTools → Application → Service Workers), scope `/`.
- [ ] Offline: with the app open, go offline and navigate — the offline page
      shows rather than a browser error.
- [ ] Edge case: logged-out manifest/sw/offline requests are NOT redirected to
      `/login`.
- [ ] Mobile sweep: dashboard, transactions, budgets, summary, chat, settings
      at 375px — no horizontal overflow, tap targets reachable, nav usable.

## Out of scope for this session

- Push notifications, background sync, full offline data.
- Splash-screen asset sets per iOS device.

## What actually happened

- Built the PWA with zero new dependencies, using Next's `manifest.ts` and
  `apple-icon.png` conventions. Next injects the manifest link, theme-color and
  apple tags automatically.
- The Supabase middleware redirects any logged-out, non-public request to
  `/login`. The manifest, `sw.js` and `offline.html` are all fetched without a
  session, so they were added to the middleware matcher's exclusion list. A
  production server confirmed each returns 200 with the right content-type (not
  login HTML) while `/dashboard` still 307s to `/login`.
- Verified at 375px: `/login` and `/offline.html` render cleanly, no overflow.
- Authenticated screens could not be opened — this checkout has no Supabase
  credentials or data. Audited them at the code level instead: the sidebar is
  `hidden md:flex` with a bottom tab bar, every data table is wrapped in
  `overflow-x-auto`, and chat bubbles use `max-w-%` with `min-w-0`. No overflow
  bug found, so no layout change was made. A full authenticated visual sweep
  should run on the Vercel preview once logged in.

## Files created / modified

- `src/app/manifest.ts`, `src/app/apple-icon.png`
- `public/icons/{icon-192,icon-512,icon-maskable-512}.png`, `public/icons/icon.svg`
- `public/sw.js`, `public/offline.html`
- `src/components/pwa/ServiceWorkerRegister.tsx`
- `src/app/layout.tsx` (viewport themeColor, appleWebApp, SW register mount)
- `src/middleware.ts` (matcher excludes manifest/sw/offline)
- `docs/decisions/007-pwa-install.md`

## Deferred to next session

- Authenticated-screen visual sweep on the preview deployment.
- Richer offline support and push notifications (explicitly out of scope).

## Addendum — Vercel public/ fix (branch `fix/pwa-assets-vercel-root`)

After #43 merged, production checks showed `/sw.js`, `/offline.html` and
`/icons/*` returning 404, while `/manifest.webmanifest` and `/apple-icon.png`
(both `src/app` routes) served fine. Cause: Vercel's framework root is `src/`, so
the repo-root `public/` folder is not deployed as static assets — the
pre-existing `public/*.svg` 404 on prod too.

Fix: serve every PWA asset from `src/app`.

- Icons moved to `src/app/_pwa/` and imported into `manifest.ts`; Next emits them
  under `/_next/static/media/` and the manifest points there.
- `sw.js` and `offline` are Route Handlers (`src/app/sw.js/route.ts`,
  `src/app/offline/route.ts`), served with the right content types; `sw.js` also
  sends `Service-Worker-Allowed: /`.
- Middleware matcher updated (`offline.html` → `offline`).
- Repo-root `public/sw.js`, `public/offline.html`, `public/icons/` removed.

Verified on a local production build: manifest, sw.js, offline, apple-icon and
all three `/_next/static/media` icon URLs return 200; `/dashboard` still 307s to
`/login` while logged out.

## Status

- [x] Complete
