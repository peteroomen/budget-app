# Weekly email digest — setup and activation

The weekly email sends each opted-in household member a Monday summary: month-to-date
income, spend and net; categories over or near their cap; the count of transactions that
need a category; and a bank-freshness warning when data is stale. Content is deterministic
(built from the numbers), not an AI call.

Like the ANZ feed, the digest ships **off**. It stays off until the steps below are done.

## How it runs

- A Vercel cron hits `GET /api/cron/weekly-email` daily. The route authenticates the
  `CRON_SECRET` bearer token, the same secret the bank-sync cron uses.
- The route sends only on **Monday in Pacific/Auckland** time. The daily schedule plus a
  weekday gate avoids weekly-cron limits and daylight-saving drift.
- A unique `(household_id, kind, period_key)` row in `email_send_log`, where `period_key`
  is the ISO week, guarantees one send per week per household, safe across retries.
- On a Monday in days 1–7 of a month the email recaps the whole previous month. Later
  Mondays report the current month to date.
- Recipients are household members with an email and `weekly_opt_in = true`. Each email
  carries a tokenised unsubscribe link (`/api/email/unsubscribe?token=…`) and RFC 8058
  `List-Unsubscribe` one-click headers. A GET of the link only shows a confirm button,
  because mail scanners open links. The POST turns the member's opt-in off with no login.
- With active focus goals, a **Focus** block recaps last week (Monday to Sunday) per focus
  category against the weekly guide, with top-ups or purchases, and gives this week's guide.
  It uses the same calculation as the Sunday `focus_weekly` push
  (`src/lib/finance/focus-weekly.ts`). If focus data can't be read, the block is left out and
  the email still sends.

## Activation steps (all performed by Peter)

1. Verify a sending domain in Resend and create an API key.
2. Set these in the Vercel project environment (Production), server-side only:
   - `RESEND_API_KEY`
   - `EMAIL_FROM` — for example `Tide <noreply@your-domain>` (must match the verified domain)
   - `APP_BASE_URL` — the production URL, used for links in the email
   - `CRON_SECRET` — already set for bank-sync; reuse it
3. Deploy. With `WEEKLY_EMAIL_ENABLED` unset or `false`, the cron returns
   `{ "status": "disabled" }` and sends nothing.
4. Test a real send off-schedule with a manual, authenticated call. The `force=1` query
   bypasses the weekday gate only; the week-key dedupe still applies:
   ```bash
   curl -s -H "Authorization: Bearer $CRON_SECRET" "$APP_BASE_URL/api/cron/weekly-email?force=1"
   ```
   Confirm the email arrives and the numbers match the Summary page. To re-test in the same
   week, delete that week's `email_send_log` row first.
5. Set `WEEKLY_EMAIL_ENABLED=true` and redeploy. The Monday cron now sends.

## Opt-out

- Each member toggles **Weekly email** in Settings → Household.
- Any email's unsubscribe link turns it off for that member.

## Notes

- No secret is ever printed by the app or written to the repository.
- A member removed from the household is not emailed (membership is checked at send time).
- A send failure for one recipient does not block the others; the week is recorded as
  `partial` and the failed recipient is retried next week.
