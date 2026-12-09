# Focus trend detail sheet (PR 3 of the focus dashboard)

**Date:** 2026-12-09
**Branch:** `feature/focus-trend` (stacked on `feature/focus-dashboard`, PR #76; includes
`fix/merchant-brand-grouping`, PR #74, for `brandOf`)
**Roadmap:** "Next enhancements" item 8. Plan: `docs/work/2026-12-09-focus-dashboard.md`
(docs PR #73), section "PR 3: trend over time (detail sheet)".
**Status:** built 2026-12-09. No migration.

## What was built

- **`src/lib/finance/focus-detail.ts`** (pure): `rollingMean` (trailing mean that skips
  unjudgeable slots), `weeklyBuckets` (Mon–Sun weeks to data through, weekly guide from the
  goal row active on the Sunday, 4-week moving average), `brandBreakdown` (spend, trips and
  average per trip by `brandOf`, against the baseline months' monthly average, tail folded
  into "Other"), `completeWeeks` and `habitStats` (purchases per week and average purchase,
  last 4 full weeks vs the baseline months; top-ups and big shops for `lumpy` goals).
- **`src/lib/finance/focus-detail-view.ts`** (pure): `focusDetailView` builds the sheet's
  view model: up to 18 months (trimmed to the first month with data), regular vs large spend
  per month (`classifyShops` for `lumpy`, `oneOffs` for `one_off`), complete / in-progress
  flags, the target per month from the goal row that judged it, the 3-month rolling line,
  goal start months, 16 weeks, brands for this month and last month, and habit stats.
- **`src/lib/actions/focus-detail.ts`**: `loadFocusDetail(categoryId)`, a server action
  returning `{ data, error }`. One `financial_snapshot` from 18 months back (or the first
  baseline month, if older) to today.
- **Components** (`src/components/dashboard/focus/`): `FocusDetailTrigger` wraps the card's
  sparkline and adds a "Details" button; `detail/FocusDetailSheet` loads on first open and
  shows a skeleton, an error with retry, or `FocusDetailContent` (monthly chart, weekly
  chart, brands, habits). Full screen on a phone, a 42rem side panel from `sm` up.

## Notes and deviations

- **Classification uses the latest goal row** (its baseline months and baseline) for every
  month, so the big-shop / one-off line is the same across the chart.
- **Rolling 3-month line:** a month gets a value only when it is complete, from the
  complete months among it and the two before (at least 2). Incomplete months break the line
  rather than dragging it down.
- **Weekly average:** needs 3 of the last 4 weeks known; the week in progress and weeks that
  touch a missing or partial month get none.
- **Brands** show this month ("Dec so far") and last month as tabs. Early in a month the
  current month alone is thin, and the plan's example ("Woolworths: 13 trips") is a full
  month. Spend counts refunds; trips count debits.
- **Habit stats for `one_off` goals** show one "Purchases" line (the brief asks for
  purchases for every goal and the split for `lumpy` ones).
- **Target and guide lines** are drawn per run of one value across the month (or week)
  bands, through Recharts' `Customized` layer, so a goal that started this month still shows
  its target. The goal-start marker sits at the left edge of the start month.
- **Colours:** top-ups / everyday use `chart-3` (dusty blue) and big shops / one-offs
  `chart-2` (warm gold). That pair passed the dataviz validator's CVD and normal-vision
  separation checks in light and dark; the sage/gold pair failed in dark mode. Averages are
  sage (`chart-1`). The theme's muted chart tokens fail the validator's chroma floor; they
  are kept for consistency with the rest of the app, with a legend, tooltips and the hatch
  as secondary encoding.
- **Focus on open:** the sheet doesn't auto-focus its first control, which would be the
  brand tabs and scrolled the sheet halfway down on a phone. Radix still traps focus.
- **Visual check:** rendered with a fixture (Oct 2025 – 7 Dec 2026, November figures from
  the plan) through a temporary route that was not committed, on `iPhone 13` and a
  1440×1000 desktop, light and dark.

## Tests (`tests/focus-detail.test.cjs`)

Rolling means with gaps and minimum points; weekly buckets across a month and a year end,
guides before and after the goal, the 4-week average skipping the open week, unreliable
months; complete weeks ending on a Sunday or not; brand grouping of truncated names, trips,
refunds, the baseline average and the "Other" fold; habit stats for `lumpy` and `one_off`
goals and with no baseline months; the view's month range, split, complete and in-progress
flags, target per goal row, rolling line, goal starts (a target change is not a start) and
the snapshot start.
