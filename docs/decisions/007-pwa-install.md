# ADR 007: PWA install via Next conventions, no next-pwa

Date: 2026-12-06
Status: Accepted

## Context

Tide should be installable on Android (and the iOS home screen) and should show
a branded screen when opened without a connection. The common route is the
`next-pwa` plugin, which wraps the build with Workbox and generates a service
worker. Tide handles money, so an aggressive precaching service worker risks
serving stale balances or an authenticated page to the wrong session.

## Decision

- No new dependency. Use Next's metadata-file conventions: `app/manifest.ts`
  for the web manifest and `app/apple-icon.png` for the iOS touch icon. Next
  injects the manifest link, theme-color and apple tags.
- Icons come from the existing brand mark (`app/icon.svg`), rasterised with
  `rsvg-convert` into 192/512 (`any`) and a full-bleed 512 (`maskable`).
- Serve every PWA asset through `src/app`, not the repo-root `public/` folder.
  Vercel's framework root for this project is `src/`, so repo-root `public/` is
  not served in production (the pre-existing `public/*.svg` 404 there too). The
  only reliably served paths are `src/app` routes and `/_next/static`.
  - Icons: imported into `app/manifest.ts` from `app/_pwa/`, so Next emits them
    under `/_next/static/media/` and the manifest references those URLs.
  - Service worker and offline page: Route Handlers (`app/sw.js/route.ts`,
    `app/offline/route.ts`), emitted as static routes in the build output.
- The service worker is conservative for a financial app: cache-first only for
  immutable `/_next/static/`, network-first for navigations with an `/offline`
  fallback. It never caches authenticated pages or data. Registered in
  production only, from a client component.
- Exclude `manifest.webmanifest`, `sw.js` and `offline` from the Supabase
  middleware matcher. They are fetched without a session and would otherwise be
  redirected to `/login`.

## Consequences

- Fewer moving parts and full control over the cache policy, which matters for a
  financial app. No Workbox version to track.
- Static assets live under `src/app`, not `public/`, because of the `src/`
  framework root. Anyone adding a PWA asset later must do the same.
- Offline support is intentionally minimal: a fallback page, not offline data.
  Richer offline behaviour is future work.
- The service worker is maintained by hand. It is small, so this is acceptable.
