# Weekly email digest

**Date:** 2026-12-07
**Branch:** feature/weekly-email-digest
**Roadmap item:** Phase 5 — Weekly update emails (confirmed 2026-09-18)

## Goal

Send each opted-in household member a weekly email: month-to-date income, spend
and net; category spend vs cap; budget remaining and spending pace; the count of
transactions needing review; and bank-freshness warnings. Reuse the app's own
financial maths. Ship behind a flag, off until activated.

## Approach

Mirror the bank-sync pattern: a Production-only, secret-authenticated cron, a
config gate, a feature flag, and service-role data access. Content is
**deterministic** (built from the snapshot numbers), not an AI call — no paid
tokens on a schedule, and predictable output. An AI-written headline can come
later.

Key decisions:

- **Provider: Resend** (`resend` dep). Simple HTTP API, good Vercel fit. Needs a
  verified sending domain and `RESEND_API_KEY` (activation steps, like Akahu).
  New dependency → ADR 008.
- **Reuse the summary maths.** Refactor `getSummaryContext` so its calculation
  works on a snapshot passed in, then feed it a service-role snapshot. Refunds
  and transfer exclusion already live there; do not recompute.
- **Service-role, household-scoped snapshot.** `financial_snapshot` is RLS and
  needs a user. Add a `security definer` RPC
  `household_financial_snapshot(p_household_id, p_from, p_to)`, granted to the
  service role only, for the cron.
- **Recipients from the DB, not env.** Weekly email goes to `household_members`
  with a `profiles.email`, each with a per-member opt-in. Check membership at
  send time (revocation stops send).
- **Duplicate-safe.** A unique `(household_id, kind, period_key)` row guarantees
  one send per ISO week per household, safe across retries and DST.
- **Schedule.** Vercel cron is UTC and the Hobby plan is coarse. Run the cron
  **daily**, send only on the target weekday in `Pacific/Auckland`, and let the
  week-key dedupe enforce once-weekly. Avoids DST drift and weekly-cron limits.
- **Unsubscribe** via a tokenised link, no login. Flips the member's opt-in off.

## Steps

- [ ] ADR 008: email provider (Resend) + deterministic weekly content
- [ ] Migration `*_weekly_email.sql`: `email_prefs` (household_id, user_id,
      weekly_opt_in, unsubscribe_token), `email_send_log`
      (household_id, kind, period_key unique, recipients, status, sent_at), and
      `household_financial_snapshot(...)` security-definer RPC (service-role grant)
- [ ] `src/lib/email/`: Resend client, `weekly-config.ts` gate, `weekly-digest.ts`
      (build content from snapshot), HTML template, `send.ts` (dedupe +
      membership + opt-in + freshness)
- [ ] Refactor `getSummaryContext` to compute from an injected snapshot
- [ ] Cron `src/app/api/cron/weekly-email/route.ts` (Bearer `CRON_SECRET`) +
      `vercel.json` daily entry + middleware exclusion
- [ ] Unsubscribe route `src/app/api/email/unsubscribe/route.ts` (token)
- [ ] Settings: a per-member "Weekly email" opt-in toggle
- [ ] Tests (`tests/weekly-email.test.cjs`): content from snapshot (refunds,
      transfers, pace), once-per-week dedupe, membership revocation stops send,
      opt-out honoured, unsubscribe flips off, freshness warning included,
      cron auth, preview/non-production refusal
- [ ] `docs/anz-setup.md` sibling: `docs/weekly-email-setup.md` activation steps
- [ ] lint, type-check, production build
- [ ] Update `docs/schema/current.md` + CLAUDE.md Current State

## Manual test steps

- [ ] With `WEEKLY_EMAIL_ENABLED=false`, the cron returns a disabled/no-op result
      and sends nothing.
- [ ] Opted-in member with transactions this month → the digest shows correct
      income, spend, net, category vs cap, pace and review count (match the app).
- [ ] Second cron run in the same ISO week → no duplicate email (dedupe row).
- [ ] Member opts out / unsubscribe link clicked → no further email to them.
- [ ] Member removed from the household → not emailed.
- [ ] Bank feed stale or import incomplete → the email carries the freshness
      warning; good performance is not implied from missing data.
- [ ] Preview/non-production deploy → cron refuses (no send).
- [ ] Missing/incorrect `CRON_SECRET` → 401.

## Out of scope for this session

- Push notifications and all event alerts (cap, big spend, feed-failed) — next
  slice, after the auto-import feed is flowing.
- AI-written email prose (deterministic content only for now).
- Live sending activation: Resend domain verification, `RESEND_API_KEY` /
  `EMAIL_FROM` in Vercel, and flipping `WEEKLY_EMAIL_ENABLED=true` are separate
  approved steps, like the Akahu activation.

## What actually happened

- Sent over **Resend's HTTP API with `fetch`, no SDK dependency** (ADR 008), rather than
  the `resend` package the plan named. The contract is one POST; the sender is injected.
- Extracted the summary maths into a pure module `src/lib/finance/summary-calc.ts`
  (`summaryFromSnapshot`, `buildSummaryPrompt`). `getSummaryContext` now fetches the
  snapshot and delegates. The digest reuses the same calculation, so refunds and transfer
  exclusion are not recomputed.
- Put the send orchestration behind a small `WeeklyEmailRepo` interface, so the weekday
  gate, dedupe, opt-in, membership and partial-failure logic test with a fake repo. The
  Supabase adapter implements it.
- Daily cron with a Monday (Pacific/Auckland) gate and ISO-week dedupe. A `force=1` query
  on the authenticated cron bypasses the weekday gate only, for the first real-send test.
- Settings → Household has a per-member "Weekly email" toggle (optimistic `Switch`).

## Files created / modified

- `docs/decisions/008-weekly-email.md`
- `supabase/migrations/20261207000000_weekly_email.sql` — `email_prefs`, `email_send_log`,
  `household_financial_snapshot` RPC
- `src/lib/finance/summary-calc.ts` (new, pure) + `src/lib/queries/summary.ts` (delegates)
- `src/lib/email/{config,resend,digest,send,supabase-repo}.ts`
- `src/app/api/cron/weekly-email/route.ts`, `src/app/api/email/unsubscribe/route.ts`
- `src/lib/supabase/middleware.ts` (self-auth bypass), `vercel.json` (daily cron)
- `src/lib/actions/email-prefs.ts`, `src/lib/queries/email-prefs.ts`,
  `src/components/settings/WeeklyEmailToggle.tsx`, `HouseholdContent.tsx`, settings page
- `tests/weekly-email.test.cjs`, `tests/weekly-email-cron.test.cjs`,
  `tests/weekly-email-database.test.cjs`
- `docs/weekly-email-setup.md`, `.env.example`, `docs/schema/current.md`

## Deferred to next session

- Live activation: verify a Resend domain, set `RESEND_API_KEY` / `EMAIL_FROM` /
  `APP_BASE_URL` in Vercel, then flip `WEEKLY_EMAIL_ENABLED=true`. All user-performed.
- Push notifications and event alerts (cap, big spend, feed-failed) — next slice, after
  the auto-import feed is confirmed flowing.
- `household_financial_snapshot` not applied to production yet (runs with the deploy).

## Status

- [x] Complete (code); activation deferred to the user
