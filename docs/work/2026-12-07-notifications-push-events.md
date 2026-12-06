# Notifications — push for events (cap + spend alerts)

**Date:** 2026-12-07
**Branch:** feature/push-notifications (next session)
**Roadmap item:** Phase 5 — Push notifications; "In-app budget alerts" (roadmap line 309)

> This is a **plan for the next session**, not built yet. It needs confirmation before any
> code, per the pre-session checklist. It is the second notifications slice; the weekly
> email (first slice) shipped in PR #46.

## Goal

An opted-in household member gets a **web push** within seconds of an import or sync when:

1. a budget cap crosses **80%** or **100%** for the month,
2. a single expense is **large** (over a set amount), or
3. a transaction **needs review** (imported with no category).

Each event fires **once**. Content is deterministic. Ships behind a flag, off until the
live bank feed is confirmed.

## Approach

Reuse the weekly-email shape: a flag, service-role access, a dedupe table, and a pure
classifier that tests without a database.

Key decisions:

- **Channel: Web Push (VAPID)** to the installed PWA. Add the **`web-push`** dependency for
  VAPID signing and RFC 8291 payload encryption — hand-rolling that is error-prone. New
  dependency → **ADR 009**. Env: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`,
  and `NEXT_PUBLIC_VAPID_PUBLIC_KEY` for the browser subscribe call.
- **Service worker.** Add `push` and `notificationclick` handlers to the existing
  `src/app/sw.js/route.ts` SOURCE string. `push` shows a notification from the JSON payload
  (title, body, url, tag). `notificationclick` focuses an open tab or opens the url
  (`/budgets` for a cap, `/transactions?cat=…` for a spend).
- **Subscriptions in the database.** `push_subscriptions` (user_id, household_id, endpoint
  unique, p256dh, auth, timestamps). RLS: a user manages only their own rows. A Settings
  control subscribes and stores the subscription through a server action, and a send that
  returns 404/410 prunes that dead endpoint.
- **Event dedupe.** `notification_events` with UNIQUE `(household_id, type, subject_key,
period_key)`. The evaluator inserts candidate events `on conflict do nothing`; the rows
  that actually insert are the new events to push. So a repeated sync never re-sends.
  - `cap_80` / `cap_100`: `subject_key = category_id`, `period_key = month`.
  - `large_spend`: `subject_key = transaction_id`, `period_key = '-'`.
  - `review_needed`: `subject_key = transaction_id`, `period_key = '-'`.
- **Evaluation trigger.** After `finish_bank_sync` reconciliation in the cron, and after a
  manual import commit, run the evaluator with a service-role snapshot (reuse
  `household_financial_snapshot`). This is the one place money changes.
- **Thresholds.** `large_spend` uses an absolute amount (household setting, default e.g.
  NZD 300); `review_needed` uses a small floor to avoid noise. A statistical outlier model
  is deferred.
- **Determinism and safety.** Content is built from numbers. Merchant and description text
  is untrusted — escape it and keep the body short. No AI on this path.
- **Opt-in.** A push subscription is itself the opt-in. Per-type toggles come later (extend
  the `email_prefs` model to a shared `notification_prefs`).

## Steps

- [ ] ADR 009: web push via `web-push` + deterministic event content
- [ ] Add `web-push` dependency; generate a VAPID key pair (committed public, secret in env)
- [ ] Migration: `push_subscriptions`, `notification_events`; RLS user-manages subscriptions
- [ ] Service worker: `push` + `notificationclick` handlers in `sw.js/route.ts`
- [ ] Subscribe flow: server action + Settings control + a "Send test push" button
- [ ] Evaluator: a **pure** classifier (snapshot + new-transaction ids → events) and a
      service orchestrator (insert-dedupe, load subscriptions, send, prune dead endpoints)
- [ ] Wire the evaluator into the bank-sync cron and the import commit path
- [ ] Flag `PUSH_NOTIFICATIONS_ENABLED`; env + `.env.example`; config gate
- [ ] Tests: pure classifier (each type, thresholds, transfers excluded), dedupe, dead-
      endpoint pruning, SW payload shape, non-production refusal
- [ ] Docs: `docs/push-setup.md`, schema, CLAUDE.md

## Manual test steps

- [ ] Subscribe in Settings on the installed PWA; "Send test push" shows a notification.
- [ ] Import a statement that pushes a category past 80% → one `cap_80` push; past 100% →
      one `cap_100` push. Re-running the import sends neither again.
- [ ] Import a single large expense → one `large_spend` push linking to that category.
- [ ] Import an uncategorised transaction above the floor → one `review_needed` push.
- [ ] A transfer never triggers a spend or cap event.
- [ ] Revoke the browser subscription, then send → the dead endpoint is pruned, no error.
- [ ] Preview/non-production deploy, or flag off → nothing is sent.

## Out of scope for this session

- Statistical-outlier "weird spend" detection (absolute threshold only for v1).
- Per-type opt-in toggles and quiet hours.
- Email for these events (push only; weekly stays email).
- In-app notification centre / the header bell feed (push only for now).

## Dependencies and gates

- **Needs the live bank feed confirmed first** (the user's existing gate: wait for a real
  transaction to import cleanly). Until then the evaluator can be exercised through manual
  imports and the test-push button.
- **iOS:** web push needs the PWA installed to the home screen and iOS 16.4+. Tide is
  already installable (PR #43/#44).

## Status

- [ ] Plan — awaiting confirmation
