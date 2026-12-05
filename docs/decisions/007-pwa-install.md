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
- Hand-write a conservative service worker (`public/sw.js`): cache-first only
  for immutable `/_next/static/`, network-first for navigations with a static
  `/offline.html` fallback. It never caches authenticated pages or data.
- Register the worker in production only, from a client component.
- Exclude `manifest.webmanifest`, `sw.js` and `offline.html` from the Supabase
  middleware matcher. They are fetched without a session and would otherwise be
  redirected to `/login`.

## Consequences

- Fewer moving parts and full control over the cache policy, which matters for a
  financial app. No Workbox version to track.
- Offline support is intentionally minimal: a fallback page, not offline data.
  Richer offline behaviour is future work.
- The service worker is maintained by hand. It is small, so this is acceptable.
