# Focus notifications and the weekly email Focus block

**Date:** 2026-12-09
**Branch:** feature/focus-notifications (stacked on feature/focus-dashboard, #76)
**Roadmap item:** 8, PR 4 of `docs/work/2026-12-09-focus-dashboard.md`

## What was built

- Four deterministic push events in `src/lib/push/focus-events.ts`, evaluated with the
  existing cap, large-spend and review events by `runPushEvaluation`, deduped through
  `notification_events` and sent through the existing sender:
  - `focus_after_spend`: a bank-feed purchase in a focus category, once per category per
    day, naming the purchase date and what's left this month ("Groceries: $86 at WOOLWORTHS
    on 3 Dec. $2,514 left this month, about $652 a week.").
  - `focus_weekly`: Sunday from 4pm Auckland time, per household and ISO week. Last week
    against the guide with top-ups or purchases, and this week's guide.
  - `focus_pace`: more than 15% over pace to data-through, once per category per ISO week.
    Suppressed when data is stale (the dashboard's `waiting` state).
  - `focus_win`: last month closed under target (per category and month), with the step-down
    suggestion after a second month under; or the saved total passing $500, $1,000, $2,500
    or $5,000 (one key per milestone).
- `src/lib/finance/focus-weekly.ts`: the weekly recap, shared by the push and the email.
- A new cron, `/api/cron/focus-weekly` (`0 4 * * 0`), that self-authenticates with
  `CRON_SECRET`. `/api/cron/` is already in the middleware bypass.
- Weekly email: a Focus block in HTML and text with the same lines as `focus_weekly`.
- The push service now loads focus goals and accounts (service role, household-scoped) and
  widens the snapshot to what the focus figures need. A failure there drops focus events
  only; cap and spend alerts still go out.

## Decisions and deviations

- **Sunday timing.** The existing crons run daily at 5–6am and 7–8am NZ, so neither can carry
  a 5pm send. Vercel Hobby allows more cron jobs as long as each runs at most once a day, so
  a weekly entry fits. 04:00 UTC on Sunday is 5pm NZDT and 4pm NZST, and Hobby may fire it
  any time in that hour, so the code accepts Sunday from 4pm to midnight Auckland time.
  The plan wasn't confirmed from Vercel; if the cron count is ever a problem, the same check
  could run inside an existing cron instead.
- **After-spend is bank-feed only** (`transactions.source = 'bank'`), dated this month and
  within 7 days. A statement import would otherwise send feedback on month-old purchases.
- **Wins wait for settling.** A closed month is only judged once data-through is 3 days past
  its end, so a late-settling 30th can't make a false win. Milestones also wait, and are held
  while any judged month is incomplete (the total would be overstated).
- **Milestones collapse.** Every passed milestone is recorded, but only the highest new one
  is pushed (`collapseKey` on `PushEvent`), so a jump past $500 and $1,000 sends one message.
- **This week's guide** is what's left of the month's target per week from the Monday
  (`remaining × 7 / days left`, as on the card). Last week's guide is the weekly target
  (`target × days / days in month`, short for a goal that started mid-week).
- **No schema change.** `notification_events.type` has no check constraint, so no migration.
- **No opt-out.** There's no `notification_prefs` model yet; per-person, per-type opt-out is a
  follow-up.

## Follow-ups

- Per-person, per-type opt-out once `notification_prefs` exists.
- The manual "Sync now" action (`syncBankAccount`) doesn't run the push evaluator, so
  after-spend only follows the daily bank-sync cron (as cap alerts do today).
- Step-down link goes to `/dashboard`; it could open the target sheet directly.

## Status

- [x] Code, tests and docs (`docs/push-setup.md`, `docs/weekly-email-setup.md`)
- Push and the weekly email stay behind their existing flags; nothing changed there.
