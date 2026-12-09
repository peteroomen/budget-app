# Focus categories: cut-back goals, progress and accountability

**Date:** 2026-12-09
**Branch (when built):** one per slice, e.g. `feature/budget-cap-history`, `feature/focus-categories`
**Roadmap:** "Next enhancements" item 8.
**Status:** roadmapped, not approved for build. Shaped from a spending review on 2026-12-09.

## Why

A 12-month review (Nov 2025 – Nov 2026, Oct 2026 excluded as partial) found the household
saves roughly nothing over a year. About $21.6k went out to savings and about $21.8k came back.
Three categories carry most of the gap:

| Category           | 12-month avg / month | Recent                         | Benchmark                                                        |
| ------------------ | -------------------- | ------------------------------ | ---------------------------------------------------------------- |
| Groceries          | $2,495               | $3,340 (Aug, Sep, Nov)         | HES 2023, 5+ people: $475.70/wk for _all_ food, ~$515/wk in 2026 |
| Dining & Takeaways | $905                 | about 24 small purchases/month | HES 2023 all-household restaurant + ready-to-eat: $85.50/wk      |
| Shopping           | $2,145               | ~$840 everyday + big one-offs  | —                                                                |

Caps alone don't change behaviour: a cap is just one more bar on the Budgets page among 16.
The goal here is a small set of categories the household has **chosen to cut back on**, with
a clear target, visible progress against where they started, and timely nudges, so the effort
feels rewarding rather than like being told off.

## What "focus" means

A focus category is an expense category with a **goal**:

- **Baseline:** what the category used to cost per month. Snapshotted when the goal starts
  (average of the last 3–6 _complete_ months), so it never drifts as new data arrives.
- **Target:** the monthly amount being aimed for. Defaults to the category's cap.
- **Start date** and an optional **end date** (a goal can be finished or paused).

Everything rewarding is measured against the baseline ("$640 less than your old normal"),
and everything accountable is measured against the target ("on pace / over pace").

## Slices

### Slice 0: cap history (prerequisite)

Caps are global standing values (ADR 003). Changing a cap today rewrites how every month
since 2026-09 reads, so "how did we do in September against what we were aiming for then?"
can't be answered once caps are adjusted, and progress over time becomes meaningless.

- `budget_cap_history` (household_id, category_id, amount_cents, effective_from date,
  created_by). Writing a cap (UI, chat confirm card) appends a row; the standing cap stays as
  the current value, so existing reads don't change.
- Budget-vs-actual for a past month uses the cap in force that month (falls back to the
  archived monthly caps up to 2026-08, then the standing cap).
- Needs the `oauth_read_only` triggers (ADR 010) and the MCP budget tool to read history.
- Small migration + one read helper. Do this before the cap reset lands, or the first set of
  "realistic" caps becomes the only history there is.

### Slice 1: focus goals (data + settings)

- `focus_goals` (id, household_id, category_id, baseline_cents, target_cents, started_on,
  ended_on, created_by). One active goal per category.
- Baseline computed server-side at creation from complete months only (reuse the coverage
  checks the connector uses); show the months used and let the user override it.
- Budgets page: a "Focus" toggle per expense category opens a small sheet showing the
  baseline and the target. Two or three active goals is the sweet spot; warn past four.

### Slice 2: focus dashboard section

A **Focus** card group at the top of the dashboard (and its own `/focus` view if it grows):

- **This month, per focus category:** spent vs target with a **pace marker** (where you
  should be on day N), so a mid-month glance says "ahead" or "behind", not just "62%".
- **This week:** groceries in particular are a weekly habit. Show week-to-date against
  target ÷ weeks in month.
- **Trend:** month by month since the goal started, with baseline and target as reference
  lines. Partial or missing months show as "incomplete", never as a win.
- **Rewards:** running "saved vs your old normal" total across focus categories, a streak of
  on-target weeks, and a small celebration state for the first month under target. Keep it
  warm and factual; no confetti on partial data.
- **Context:** large one-offs inside a focus category (reuse the connector's one-off rule)
  are labelled, so one Costco stock-up reads as an exception.

### Slice 3: focus notifications

Extend the push evaluator (`docs/work/2026-12-07-notifications-push-events.md`) with focus
events, using the same `notification_events` dedupe and the same gate
(`PUSH_NOTIFICATIONS_ENABLED` stays false until the live bank feed is confirmed):

| Event          | When                                                        | Dedupe key                 |
| -------------- | ----------------------------------------------------------- | -------------------------- |
| `focus_pace`   | a focus category is >15% ahead of pace, at most once a week | category + ISO week        |
| `focus_weekly` | weekly check-in: each focus category's week vs target       | household + ISO week       |
| `focus_win`    | a month closes under target, or a new savings milestone     | category + month/milestone |

Content stays deterministic and built from numbers (no AI on this path). Per-type toggles
arrive with the shared `notification_prefs` model. The weekly email (behind
`WEEKLY_EMAIL_ENABLED`) gets a focus section with the same numbers.

### Slice 4: Claude awareness

- Chat context and the monthly summary include active focus goals (baseline, target, pace),
  so "how are we going on groceries?" is answered against the goal.
- The MCP connector's budget-vs-actual tool reports focus goals and cap history (read-only).

## Data hygiene to do first (no code)

Focus numbers are only motivating if they're right. Before slice 2 is used:

- Recategorise own-account transfers sitting in **Other** as **Savings Transfer**
  (e.g. "PETER & MEGAN BILL PAYMENT" credits). They currently reduce Other's spend.
- Move **The Meadows Centre** payments (since Nov 2026) from Other to **Childcare**.
- Keep mortgage payments in **Housing** (some sit in Loan Repayments).

## Open questions

- Weekly or monthly targets for groceries? Monthly caps with a weekly view is the default.
- Should a focus goal have a **stepped** target (e.g. $2,800 → $2,500 → $2,200 over three
  months) rather than one jump?
- Shared accountability: both Peter and Megan get the same notifications, or each opts in?
- Where do big planned purchases go? A "sinking fund" concept (save ahead for one-offs)
  would complement Shopping as a focus, but is a separate feature.

## Out of scope

- Gamification beyond streaks and milestones (points, badges, leaderboards).
- Per-person spending attribution (needs card-to-person mapping).
- Any AI-generated notification content.

## Detailed build plan

All slices are planned in detail, and reordered, in `docs/work/2026-12-09-focus-dashboard.md`.
That plan stores the target on the goal (versioned), so the dashboard no longer depends on
cap history, and adds a rolling 4-week view, left to spend per week, a trend detail sheet, a
big-shop vs top-up breakdown and a post-purchase nudge.
