# Focus dashboard: build plan for groceries and shopping cut-backs

**Date:** 2026-12-09 (revised the same day with additions)
**Roadmap:** "Next enhancements" item 8. This plan details all slices of
`docs/work/2026-12-09-focus-categories.md` and reorders them.
**Status:** approach agreed 2026-12-09 (see Decisions). Nothing is built yet.

## Goal

Help Peter and Megan spend less on Groceries, Shopping and Dining & Takeaways. Opening Tide should answer four questions in a few seconds:

1. Are we on track this month and this week?
2. How much can we still spend this week?
3. Is it getting better over time?
4. How much have we saved against our old normal?

## What November's data shows (and why it shapes the plan)

From the connector on 2026-12-09:

**Groceries, Nov 2026: $3,639** (cap $2,200; median of May–Sep $3,068).

| Shop type                       | Spend  | Trips | Notes                          |
| ------------------------------- | ------ | ----- | ------------------------------ |
| Costco stock-up (30 Nov)        | $1,310 | 1     | 36% of the month in one trip   |
| Pak'nSave big shops             | $1,275 | 3     | $752 on 16 Nov, $447 on 30 Nov |
| Woolworths top-ups              | $812   | 13    | about $62 a trip, three a week |
| Small shops (Front Paddock etc) | $242   | 14    | bakery, berries, farm shop     |

**Shopping, Nov 2026: $2,603** (cap $800; median of May–Sep $1,248). Spotlight $638,
Kmart $530 over 3 trips, Bunnings $384, Farmers $300, and a cluster of purchases on 30 Nov
that looks like Black Friday or Christmas.

**Dining & Takeaways, Nov 2026: $875** (cap $450; median of May–Sep $845). 26 purchases,
about $34 each, spread over 23 merchants. No one-offs: the habit is how often, not how much.

What this means for the design:

- **Groceries spending comes in lumps, so the month boundary misleads.** $1,757 of
  stock-up shopping landed on 30 Nov, so December reads $93 on day 9, "under pace by $404".
  The 4 weeks to 7 Dec tell the real story: **$3,336, 18% above the old normal**. The
  calendar month alone makes November look terrible and December look brilliant. The fix:
  a **rolling 4-week** figure next to the month figure.
- **The cause is payday.** You do a big shop as soon as you're paid at the end of the month,
  so some calendar months get two payday shops and some get none. Any single month is
  noisy. As well as the rolling 4 weeks, show a **3-month average**, which absorbs the
  extra shop (see PR 2).
- **The one-off rule is wrong for Groceries.** It flags the Costco and Pak'nSave big shops
  as one-offs, but they're the main pattern, not exceptions. For Groceries, show **big shops
  vs top-ups** instead of one-off labels. Keep one-off labels for Shopping.
- **For Dining & Takeaways, count matters more than size.** Show purchases this week against
  the old weekly rate (about 6 a week) and the average spend per purchase.
- **Top-ups are the habit to change.** Thirteen Woolworths trips a month is $800. Trips per
  week and average top-up size are the numbers most worth seeing.
- **Starting a Shopping goal in December is a bad idea, because of Christmas.** Recommended:
  start Groceries now and Shopping on 1 January. A December Shopping goal would either fail
  or need a Christmas allowance.
- **Store names are truncated and split.** "WOOLWORTHS N", "WOOLWORTHS NZ", "PAK N SAVE C",
  "PAK N SAVE CLARENCE" and "COSTCO WHS A" show up as separate merchants. Group them for
  display (see the merchant grouping prerequisite below).

## Where it goes: on the existing dashboard

`/dashboard` is already the page you land on after login (`auth/callback` and `auth/confirm`
both send you there). Add the Focus section **at the top of `/dashboard`** rather than on a
new page:

- It's the page both of you already open, so it gets seen without changing habits.
- The current dashboard is a month report: KPI cards, a category chart and top merchants.
  Focus is the "how are we tracking right now" view that the dashboard-vs-summary note in the
  roadmap asked for, so it fits there.
- Tapping a focus card opens a **detail sheet** with the long-term trend and the shop
  breakdown (PR 3). That holds the depth without needing a separate page.

How the section behaves by month:

| Month selected                | Focus section shows                                                              |
| ----------------------------- | -------------------------------------------------------------------------------- |
| Current month                 | Full section: pace, left to spend, this week, rolling 4 weeks and saved total.   |
| A past month                  | One compact row per category: result vs target ("$2,310 of $2,400 · on target"). |
| Before the first goal started | Hidden.                                                                          |
| No active goals               | One dismissible prompt: "Pick categories to cut back on →" (links to Budgets).   |

## Data freshness

Measure pace against **"data through"**, the latest transaction date across the household's
spending accounts. Don't measure it against today.

- Show "Data to 7 Dec" on the section header. If data through is more than 3 days old,
  replace "ahead of pace" wording with a neutral "waiting for recent transactions" note.
- When coverage is incomplete (`coverage.complete === false`), never show a win, streak or
  celebration for the affected period. Show "incomplete" instead.
- The live bank feed was confirmed on 2026-12-09, so notifications (PR 4) can use settled
  bank transactions as they arrive.

## Build order

| PR  | Branch                        | What                                                                  | Needs     |
| --- | ----------------------------- | --------------------------------------------------------------------- | --------- |
| 0   | `fix/merchant-brand-grouping` | Group truncated store names into brands for display                   | —         |
| 1   | `feature/focus-goals`         | `focus_goals` table, baseline, Focus switch on Budgets                | —         |
| 2   | `feature/focus-dashboard`     | Dashboard section: pace, left per week, week, rolling averages, saved | 1         |
| 3   | `feature/focus-trend`         | Detail sheet: 12-month trend chart and shop breakdown                 | 0, 2      |
| 4   | `feature/focus-notifications` | Push events and a weekly email focus section                          | 2         |
| 5   | `feature/focus-claude`        | Chat, monthly summary and MCP know about focus goals                  | 1         |
| —   | later                         | Cap history (the old slice 0), planned purchases, streaks             | see below |

PRs 0 and 1 can run in parallel. PR 2 is the first one you'd notice day to day.

## PR 0: merchant brand grouping (prerequisite for the breakdown)

ANZ truncates merchant names (about 12 characters in statements and card descriptions), so
one store shows up under several names. Don't change stored names, because the merchant map
and duplicate checks depend on them.

- `src/lib/finance/merchant-brand.ts`: `brandOf(merchant)` returns a display brand from a
  small prefix table (`WOOLWORTHS` → Woolworths, `PAK N SAVE` / `PAKNSAVE` → Pak'nSave,
  `COSTCO` → Costco, `NEW WORLD` → New World, `KMART` → Kmart, `THE WAREHOUS` → The
  Warehouse, `SPOTLIGHT` → Spotlight). Anything else falls back to the merchant name in
  title case.
- Use it in the focus breakdown. Top Merchants on the dashboard can adopt it too; it's a
  one-line change, so include it.
- Tests: each prefix, an unknown merchant, and the case where names differ only in case.

## PR 1: focus goals (data and settings)

### Change from the roadmap plan: targets live on the goal, not the cap (agreed)

The roadmap plan makes cap history a prerequisite, because changing a standing cap rewrites
past months. If the focus **target is stored on the goal row** and is versioned, the
dashboard never reads cap history:

- A new goal's target defaults to **85% of the baseline, rounded down to $100**. That gives
  $2,600 for Groceries, $1,000 for Shopping and $700 for Dining & Takeaways, the starting
  targets agreed on 2026-12-09.
- So that the Budgets page doesn't show a different number, the sheet has an "Also set the
  budget cap to this" option, ticked by default. It writes the standing cap through the
  existing budget action, from the UI (not chat, so ADR 006 is unaffected).
- Editing a target **ends the current goal row and starts a new one** from today. A past
  month is then judged by the row that was active in it.

Cap history is still worth doing for the Budgets page and the MCP connector, but it no longer
blocks this work.

### Migration: `focus_goals`

| Column          | Type        | Notes                                                      |
| --------------- | ----------- | ---------------------------------------------------------- |
| id              | uuid PK     | `gen_random_uuid()`                                        |
| household_id    | uuid        | FK → households, RLS by membership like `budgets`          |
| category_id     | uuid        | FK → categories, expense type only (checked in action)     |
| baseline_cents  | integer     | Snapshotted at creation, > 0                               |
| baseline_months | text[]      | The `YYYY-MM` months the baseline used (for display)       |
| target_cents    | integer     | > 0                                                        |
| style           | text        | `'lumpy'` (big shops vs top-ups) or `'one_off'`; see below |
| started_on      | date        | Pacific/Auckland date; may be in the future                |
| ended_on        | date null   | Null = active                                              |
| created_by      | uuid        | FK → auth.users                                            |
| created_at      | timestamptz | `now()`                                                    |

- Partial unique index: one active goal per `(household_id, category_id)` where `ended_on is null`.
- RLS select, insert and update for household members. No delete: ending a goal sets `ended_on`.
- `oauth_read_only` and `oauth_read_only_truncate` triggers (ADR 010), or
  `tests/mcp-database.test.cjs` fails.
- Update `docs/schema/current.md`. The migration runs with the deploy.
- `style` decides how large purchases are explained. It defaults to `lumpy` for Groceries
  and `one_off` for everything else, and you can change it in the sheet.
- Every card shows **purchases this week** and the average per purchase, against the
  baseline months. For Dining & Takeaways that is the main habit line ("4 this week · usually
  6"); for `lumpy` goals it splits into big shops and top-ups.

### Baseline

- **Median of the last 6 complete months** for the category. Use the median, not the mean,
  so one Costco or furniture month doesn't inflate the "old normal" and turn later luck into
  "savings". For Groceries the median is $3,068, which is a fair "old normal".
- Complete means a closed month with no gap or partial-month flag. Reuse the checks in
  `src/lib/mcp/coverage.ts` (`accountMonths`). Exclude the current month.
- The sheet shows the months used and the value, and lets you override the value.
- If fewer than 3 complete months are available, ask for a manual baseline.

### UI: Budgets page

- A small "Focus" switch on each expense category row in `BudgetList`. Turning it on opens a
  `Sheet` with: baseline (with its months), target (default as above, editable), start date
  (today or the 1st of next month) and style.
- Turning it off asks "End this goal?" and sets `ended_on`.
- Show a warning once there are more than 4 active goals.
- Server actions in `src/lib/actions/focus.ts`: `startFocusGoal`, `updateFocusTarget`
  (ends the old row, starts a new one) and `endFocusGoal`, each returning `{ data, error }`.
  Use a controlled `useState` with a hidden input for any `Select` (see CLAUDE.md).

## PR 2: the dashboard section

### Layout (mobile first, one card per focus category)

Figures are real for 9 Dec (data to 7 Dec), with the agreed targets of $2,600 and $1,000.
The week line and the saved total are illustrative. The month bar and the rolling figures
disagree on purpose: the month looks great because of the 30 Nov payday shop, while the
rolling figures show where spending really is.

```
Focus · Data to 7 Dec                       Saved vs old normal: first result on 1 Jan
┌──────────────────────────────────────────────┐  ┌──────────────────────────────────┐
│ Groceries                       $93 of $2,600│  │ Shopping         $173 of $1,000  │
│ ▓░░░░░░░|░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │  │ ▓▓▓▓▓▓░|░░░░░░░░░░░░░░░░░░░░░░░░ │
│ Under pace by $494                           │  │ Under pace by $53                │
│ Left: $2,507 · about $730 a week             │  │ Left: $827 · about $240 a week   │
│ Last 4 weeks  $3,336 · 18% above old normal  │  │ Last 4 weeks  $2,140 · 86% above │
│ 3-month avg   $3,340 ·  9% above old normal  │  │ 3-month avg   $1,583 · 27% above │
│ This week  $93 of $587 · 2 top-ups           │  │ Incl. one-off: Spotlight $638    │
│ ▁▃▅▆▅▄▃  baseline ┄┄  target ──              │  │ ▃▅▇▄  baseline ┄┄  target ──     │
└──────────────────────────────────────────────┘  └──────────────────────────────────┘
```

Per category card (`FocusCategoryCard`):

- **Month bar:** spent vs target, with a tick at the pace point
  (`target × dataThroughDay / daysInMonth`). The label reads "Under pace by $X" or
  "Over pace by $X". Use badges `accent` for under, `warn` for 0–15% over and `danger` for
  more than 15% over. Show the number in `font-mono`.
- **Left to spend (new):** `target − spent`, and per week for the rest of the month:
  `remaining × 7 / daysLeft`. This is the most useful number when you're standing in a shop.
  When it's negative, say "Over by $X" and don't show a per-week figure.
- **Last 4 weeks (new):** spend over the 28 days to data-through, against
  `baseline × 28 / 30.4`. This smooths out stock-ups that land at the end of a month, which
  is exactly what happened on 30 Nov.
- **3-month average (new):** the mean of the last 3 complete calendar months, against the
  baseline. Payday shops move between months, and an average over 3 months absorbs that.
  Incomplete months are skipped, and the label names the months used in a tooltip.
- **This week:** Monday to the data-through date. The weekly target is
  `target × 7 / daysInMonth`, a guide rather than a second budget. A week that spans two
  months uses the current month's target. For `lumpy` goals, add the number of top-ups this
  week.
- **Trend sparkline:** monthly spend from the 3 months before the goal started up to now,
  with the baseline drawn as a dashed line and the target as a solid one. Incomplete months
  are hollow. Tapping it opens the detail sheet (PR 3).
- **Large purchases:**
  - `one_off` style (Shopping): "Includes 1 one-off ($638, Spotlight)". Move `oneOffs` and
    `ONE_OFF_RULE` out of `src/lib/mcp/tools/category.ts` into
    `src/lib/finance/one-offs.ts`, so the MCP tool and the dashboard share one rule.
  - `lumpy` style (Groceries): no one-off labels. A note like "Big shop on 30 Nov ($1,757)
    is in the last 4 weeks" if a big shop happened in the last 4 weeks but before this month.
- **Goal starting later:** if `started_on` is in the future, show baseline, target and start
  date, plus this month's spend so far, so the first month isn't a surprise.
- **Step-down suggestion (new):** when the last 2 complete months were both under target,
  the card offers "Under target twice in a row. Lower it to $X?", where X is the higher of
  the two months rounded up to $50. One tap opens the target sheet with X filled in. This is
  how targets roll back over time. It never appears on incomplete data.

Section header (`FocusSection`):

- **Saved vs old normal** (`font-display` hero number): the sum over **complete months since
  each goal started** of `baseline − actual`. The month a goal starts in counts in full, so
  December 2026 (Christmas food) is the first month and will probably be above the old
  normal. That's accepted, and payday lumps even out as months add up. Until the first
  month closes, the header says "first result on {date}". Show it honestly when it's negative: "$210 above
  old normal so far". The current month shows separately as "On track to save about $X this
  month", labelled as an estimate and excluded from the total.
- **Data to {date}** freshness label, as above.

### Shop classification (used by PR 2 and PR 3)

For `lumpy` goals, split debits into **big shops** and **top-ups**:

- Big shop: at least the larger of $200 and 2.5× the category's median debit over the
  baseline months. In November that catches the Costco and Pak'nSave shops and leaves
  Woolworths runs as top-ups.
- Top-up: everything else.
- One pure function, `classifyShops(debits, baselineDebits)`, in `focus-calc.ts`. The
  threshold is shown in the detail sheet ("Big shop = $200 or more") so it isn't a black box.

### Code shape

| File                                                     | Role                                                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/lib/finance/focus-calc.ts`                          | Pure functions: `paceFor`, `leftToSpend`, `rolling28`, `weekToDate`, `monthlySeries`, `savedVsBaseline`, `dataThrough`, `classifyShops`. No I/O. |
| `src/lib/finance/one-offs.ts`                            | Moved one-off rule (the MCP tool imports it from here).                                                                                          |
| `src/lib/queries/focus.ts`                               | Loads active goals, plus one `getFinancialSnapshot` from the earliest needed month to today, and calls focus-calc.                               |
| `src/components/dashboard/focus/FocusSection.tsx`        | Server component: header and grid. Renders nothing when there are no goals.                                                                      |
| `src/components/dashboard/focus/FocusCategoryCard.tsx`   | Bar, left to spend, week, rolling 4 weeks and large-purchase note.                                                                               |
| `src/components/dashboard/focus/FocusTrendSparkline.tsx` | Client chart component.                                                                                                                          |
| `src/components/dashboard/focus/FocusPastMonthRow.tsx`   | The compact past-month variant.                                                                                                                  |
| `src/app/(app)/dashboard/DashboardContent.tsx`           | Render `<FocusSection month={month} />` above the KPI grid, with its own `Suspense` skeleton.                                                    |

All spending figures use the existing rules (`expenseCents`): refunds reduce spend,
transfers are excluded, and everything is integer cents in Pacific/Auckland dates. Keep each
component under about 150 lines. Check the `dataviz` skill before writing chart code.

## PR 3: trend over time (detail sheet)

Tapping a focus card opens a `Sheet` (full screen on mobile) for that category. This is the
"graph showing the change over time".

1. **Monthly trend, up to 18 months** (data goes back to Oct 2025). Stacked bars per month:
   for `lumpy` goals big shops and top-ups, for `one_off` goals everyday spend and one-offs.
   A **3-month rolling average line** over the bars smooths out payday shops. Reference
   lines for the baseline (dashed) and the target (solid). A vertical marker shows
   when the goal started, so before and after are easy to compare. Incomplete months are
   hatched or hollow and say so in the tooltip.
2. **Weekly line, last 16 weeks:** spend per Mon–Sun week with the weekly target line. For
   Groceries this is the clearest view of whether the habit is changing, because it isn't
   affected by when the month ends. Also show a 4-week moving average.
3. **Where it goes:** brands for this month vs the old normal (using PR 0), with trip
   counts and the average spend per trip, e.g. "Woolworths: 13 trips, $62 average".
4. **Habit stats** for `lumpy` goals: top-ups per week and the average top-up, now vs the
   baseline months. "Top-ups: 3.0 a week → 1.8" is the kind of progress that motivates
   even before the total moves.

Data: one snapshot from `min(started_on − 12 months, earliest data)` to today, reusing
`monthlySeries` and `classifyShops`. Load it only when the sheet opens (a server action), so
the dashboard stays fast.

## PR 4: notifications and the weekly email

This extends the push evaluator (`docs/work/2026-12-07-notifications-push-events.md`)
with the same `notification_events` dedupe. Focus events need no flag of their own: they go
out whenever push is on. The live bank feed was confirmed on 2026-12-09, which was the
condition for push, so push itself is switched on with the activation steps in
`docs/push-setup.md` (Peter generates the VAPID keys, sets the env vars in Vercel and sets
`PUSH_NOTIFICATIONS_ENABLED=true`). That can happen before this PR. All text is built from
numbers, with no AI on this path.

| Event                     | When                                                                               | Example                                                                    | Dedupe key                    |
| ------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------- |
| `focus_after_spend` (new) | A bank-feed transaction lands in a focus category, at most once a day per category | "Groceries: $86 at Woolworths. $1,240 left this month, about $410 a week." | category + date               |
| `focus_weekly`            | Sunday at 5pm, before the week's shopping                                          | "Last week: groceries $540 of $497, 3 top-ups. This week's guide: $480."   | household + ISO week          |
| `focus_pace`              | A focus category is more than 15% over pace, at most once a week                   | "Shopping is $180 over pace for 12 Dec."                                   | category + ISO week           |
| `focus_win`               | A month closes under target, or the saved total passes $500, $1,000, $2,500…       | "November groceries: $2,150, $918 under your old normal."                  | category + month or milestone |

- `focus_after_spend` is the strongest of these: feedback while you still remember the shop.
  It's **on by default** (agreed). Settled transactions arrive a day or two late, so the
  message names the purchase date.
- Both of you receive these by default. Per-person, per-type opt-out uses the shared
  `notification_prefs` model when it lands.
- Never send a win or milestone when coverage is incomplete.
- When a `focus_win` follows a second month under target, it carries the step-down
  suggestion and links to the target sheet.
- The weekly email (behind `WEEKLY_EMAIL_ENABLED`, still false) gets a Focus block with the
  same numbers as `focus_weekly`.

## PR 5: Claude awareness

- Chat context and the monthly summary include active focus goals (baseline, target, pace,
  rolling 4 weeks and top-up stats), so "how are we going on groceries?" is answered against
  the goal.
- The MCP connector's budget-vs-actual and category-detail tools report focus goals
  (read-only). Category detail should use `classifyShops` for `lumpy` goals instead of
  calling big shops one-offs.

## Considered and left for later

| Idea                                                 | Verdict                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Planned purchases** for Shopping                   | Strong, but later. Mark a transaction "planned" (Christmas, a birthday, school uniforms) so it counts toward the total but not toward pace warnings. It needs a schema change and a UI on the transaction row. Revisit after a month or two of goals; December's Christmas spend is accepted as over. |
| Streaks and celebrations                             | After PR 2 has been used for a few weeks. Weekly on-target streaks for Groceries and a "first month under target" state. They're only rewarding once the numbers are trusted.                                                                                                                         |
| Stepped targets ($2,800 → $2,500 → $2,200)           | Covered by the step-down suggestion in PR 2 and editing the target (a versioned row). No fixed schedule.                                                                                                                                                                                              |
| Pay-cycle months (payday to payday)                  | Would fit how you shop, but every other page uses calendar months. The 3-month average and rolling 4 weeks cover the problem; revisit if they don't.                                                                                                                                                  |
| Cap history (old slice 0)                            | Still useful for Budgets and the connector. It's no longer blocking.                                                                                                                                                                                                                                  |
| NZ benchmarks (Stats NZ HES) on the chart            | No. The categories don't match, and a line saying "the average household spends less" is discouraging rather than useful.                                                                                                                                                                             |
| Wishlist or cooling-off period for Shopping          | Out of scope. It doesn't work from bank data. Better handled by a shared note or list outside Tide.                                                                                                                                                                                                   |
| Points, badges, leaderboards, per-person attribution | Out of scope, as in the roadmap plan.                                                                                                                                                                                                                                                                 |

## Tests (`tests/focus.test.cjs`, run by `pnpm test`)

- Pace uses data-through, not today. A stale feed produces the "waiting" state, not "under pace".
- Left to spend per week with 0, 1 and many days left, and when already over.
- Rolling 28 days across a month boundary (the 30 Nov stock-up counts in early December).
- 3-month average skips incomplete months and uses complete months only.
- Step-down suggestion: shown after 2 complete months under target, rounded up to $50,
  hidden on incomplete data.
- Default target: 85% of baseline rounded down to $100 ($3,068 → $2,600, $1,248 → $1,000,
  $845 → $700).
- Weekly window: Monday start, crossing a month boundary, a short first week.
- `classifyShops` with November's groceries: Costco and the Pak'nSave shops are big, and
  Woolworths runs are top-ups.
- Baseline median excludes partial, gap and current months, and errors under 3 months.
- Saved total counts only complete months since `started_on`, can go negative, and ignores a
  goal that hasn't started.
- Target change: a past month reads the goal row that was active then.
- Refunds in a focus category reduce spend, and transfers are ignored.
- One-off rule: existing MCP tests still pass after the move.
- `brandOf`: each prefix and the fallback.
- `mcp-database.test.cjs` covers the new table's OAuth triggers.
- PR 4: dedupe keys, no wins on incomplete coverage, and nothing sent while push is off.

## Before using it: data hygiene (no code)

From the roadmap plan, worth doing before the first baseline is snapshotted, because the
baseline is frozen at creation:

- Recategorise own-account transfers sitting in Other as Savings Transfer.
- Move The Meadows Centre payments from Other to Childcare.
- Fix the 7 uncategorised December transactions.

## Decisions (agreed 2026-12-09)

1. **Placement:** top of `/dashboard`, with a detail sheet per category.
2. **Targets live on the goal**, versioned, with an option to keep the budget cap in step.
3. **Start dates:** Groceries, Shopping and Dining & Takeaways all start now (December). December will be over
   (Christmas food, November's stock-up), and that's accepted.
4. **Old normal:** the median of the last 6 complete months.
5. **Targets:** $2,600 for Groceries, $1,000 for Shopping and $700 for Dining & Takeaways,
   then roll them back. The
   step-down suggestion prompts when two months in a row come in under.
6. **After-purchase notifications:** on by default.
7. **Rolling averages:** rolling 4 weeks and a 3-month average on the card, and a 3-month
   rolling line on the trend chart, to absorb payday shops.
8. **Live bank feed:** confirmed 2026-12-09. Focus notifications need no extra flag.
9. **Dining & Takeaways** is the third goal.
10. **Note from the PR 1 build:** as of 9 Dec the last 6 complete months are May–Sep plus
    Nov, so the default targets come out at $2,700 (Groceries, baseline about $3,190),
    $1,100 (Shopping, about $1,411) and $700 (Dining & Takeaways, about $860). Enter $2,600
    and $1,000 in the start sheet to use the agreed targets.
11. **Build:** one agent and one branch per PR, with the branch names in the build order.
