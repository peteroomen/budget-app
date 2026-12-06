# ADR 008: Weekly email digest

Date: 2026-12-07
Status: Accepted

## Context

The roadmap commits to a weekly household update email: month-to-date income,
spend and net; category spend versus cap; budget remaining and pace; the count
of transactions needing review; and bank-freshness warnings. It is the first
slice of the notifications work (push alerts come later). The app has no email
provider yet, and scheduled jobs run with no user session.

## Decision

- **Send over Resend's HTTP API with `fetch`, no SDK dependency.** One POST to
  `https://api.resend.com/emails`. This keeps the dependency list unchanged and
  avoids tracking an SDK. The sender is injected, so tests use a fake.
- **Deterministic content, no AI.** The email is built from the snapshot numbers,
  not a model call. It is cheap, predictable and reuses the app's own maths. An
  AI-written headline can be added later.
- **Reuse the summary calculation.** The pure calculation moves to
  `src/lib/finance/summary-calc.ts`; `getSummaryContext` and the digest both use
  it, so refunds and transfer exclusion are handled once.
- **Service-role, household-scoped snapshot.** `financial_snapshot` is RLS and
  needs a user. A new `security definer` RPC `household_financial_snapshot`,
  granted to the service role only, serves the cron.
- **Mirror the bank-sync pattern:** a Production-only, `CRON_SECRET`-authenticated
  cron; a `weeklyEmailConfig()` gate; a `WEEKLY_EMAIL_ENABLED` flag that stays
  off until activated; and a service-role client.
- **Recipients from the database.** Household members with an email, each with a
  per-member opt-in (`email_prefs`) and a tokenised unsubscribe link. Membership
  is checked at send time.
- **Duplicate-safe.** `email_send_log` is unique on `(household_id, kind,
period_key)`, where `period_key` is the ISO week. The cron runs daily and
  sends only on the target weekday in `Pacific/Auckland`; the week key stops
  double-sends and absorbs DST drift and Vercel cron coarseness.

## Consequences

- No new dependency; the Resend API contract is small and stable.
- Email content cannot drift from the app's figures, because both read the same
  calculation.
- A second security-definer RPC exists; it is service-role only and scoped by an
  explicit household id.
- Live sending needs activation (Resend domain + `RESEND_API_KEY` / `EMAIL_FROM`
  in Vercel, then `WEEKLY_EMAIL_ENABLED=true`) — separate approved steps, like
  the Akahu feed.
- Push notifications and event alerts are a later slice and reuse this
  recipient/opt-in model.
