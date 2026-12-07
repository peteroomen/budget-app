# Weekly email: safe unsubscribe and first-week recap

**Date:** 2026-12-08
**Branch:** fix/weekly-email-unsubscribe-recap
**Roadmap item:** Phase 5 — Notifications (follow-up to PR #46)

## Goal

Mail scanners cannot unsubscribe a member, and the first Monday of a month sends a recap of
the whole previous month.

## Approach

- `GET /api/email/unsubscribe` validates the token and shows a confirm form. It never writes.
  `POST` does the update. It serves the form and RFC 8058 one-click requests.
- Every send carries `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
- `digestMonth(now)`: NZ day 1–7 → previous month, otherwise the current month. Exactly one
  Monday falls in days 1–7. The snapshot range follows the digest month.

## Manual test steps

- [ ] Open an unsubscribe link: a confirm page shows and the toggle in Settings stays on.
- [ ] Press Unsubscribe: the "Unsubscribed" page shows and the Settings toggle is off.
- [ ] Edge: a malformed token gives 400. An unknown token gives 404. Neither writes.
- [ ] Next first-Monday send: the subject reads "Tide monthly recap — <previous month>".

## Status

- [x] Complete — 62 tests, lint and type-check pass.
