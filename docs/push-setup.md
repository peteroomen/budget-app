# Push notifications — setup and activation

Web push for budget events: a cap crossing 80% or 100% for the month, a large single expense,
or a transaction imported with no category. Events fire once, are evaluated after an import or
sync, and are deterministic (no AI). Ships **off** behind `PUSH_NOTIFICATIONS_ENABLED`.

## How it runs

- The evaluator runs after `finish_bank_sync` in the bank-sync cron, and after a manual import
  commit. It reads a service-role `household_financial_snapshot`, classifies events, inserts
  them into `notification_events` (`on conflict do nothing`) and pushes only the new rows.
- `notification_events` is unique on `(household_id, type, subject_key, period_key)`, so each
  event fires once. A cap uses the category id + month; a transaction event uses its id.
- Recipients are the browser subscriptions in `push_subscriptions`. A subscription is the
  opt-in. A send that returns 404/410 prunes that dead endpoint.
- Content is built from the numbers only. Merchant text is shown as plain notification text.

## Focus events

Sent to the same subscriptions whenever push is on. They have no flag of their own and are on
by default for both of you (there is no per-person opt-out yet). Logic:
`src/lib/push/focus-events.ts`; the weekly figures: `src/lib/finance/focus-weekly.ts`.

| Type                | When                                                                                                                             | Dedupe (`subject_key` / `period_key`)          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `focus_after_spend` | A bank-feed purchase (not a statement import) lands in a focus category, dated this month and in the last 7 days                 | category id / NZ date sent                     |
| `focus_weekly`      | Sunday from 4pm Auckland time: last week vs the guide, top-ups or purchases, and this week's guide                               | `household` / ISO week                         |
| `focus_pace`        | More than 15% over pace to "data through". Never while the data is more than 3 days old                                          | category id / ISO week                         |
| `focus_win`         | Last month closed under target (with the step-down suggestion after a second month under), or the saved total passes a milestone | category id / month; `saved` / milestone cents |

- Wins and milestones wait until data runs 3 days past the month end, and never use a month
  with incomplete coverage. Only the highest new milestone is pushed; lower ones are recorded.
- `focus_weekly` runs from its own cron, `/api/cron/focus-weekly`, at 04:00 UTC on Sundays
  (`src/vercel.json`). That is 5pm in summer (NZDT) and 4pm in winter (NZST); Hobby crons can fire
  any time in that hour. It uses `CRON_SECRET` like the other crons. The other focus events
  are evaluated with the existing ones after the bank-sync cron and after an import.

## Activation steps (all performed by Peter)

1. Generate a VAPID key pair:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Set these in the Vercel project environment (Production), server-side:
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (private is a secret)
   - `VAPID_SUBJECT` — `mailto:you@your-domain` or your app URL
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` — the same value as `VAPID_PUBLIC_KEY`
3. Deploy. With `PUSH_NOTIFICATIONS_ENABLED` unset or `false`, no event push is sent, but
   subscribing and the test push still work.
4. On the installed PWA, open Settings → Household → Push notifications → "Turn on for this
   device", allow the browser prompt, then "Send test" and confirm the notification arrives.
5. Set `PUSH_NOTIFICATIONS_ENABLED=true` and redeploy once the live bank feed is confirmed.

## Notes

- iOS needs the PWA installed to the home screen and iOS 16.4+. Android and desktop Chrome
  work once subscribed.
- Each person subscribes on each device they want alerts on.
- No secret is printed by the app or committed. The VAPID private key lives only in env.
- Thresholds: large spend defaults to NZD 300, the review floor to NZD 50 (code defaults).
