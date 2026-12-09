# Focus section on the dashboard (PR 2 of the focus dashboard)

**Date:** 2026-12-09
**Branch:** `feature/focus-dashboard` (stacked on `feature/focus-goals`, PR #75)
**Roadmap:** "Next enhancements" item 8. Plan: `docs/work/2026-12-09-focus-dashboard.md`
(docs PR #73), section "PR 2: the dashboard section", "Data freshness" and "Tests".
**Status:** built 2026-12-09. No migration.

## What was built

- **`src/lib/finance/focus-calc.ts`** (pure): `dataThrough`, `isStale`, `paceFor` /
  `paceBadge`, `leftToSpend`, `rolling28`, `monthlySeries`, `threeMonthAverage`,
  `weekToDate`, `purchaseStats`, `classifyShops`, `bigShopDays`, `savedVsBaseline`,
  `monthSavingEstimate`, `stepDownSuggestion`, plus `categorySpend` / `categoryDebits`
  (spend by `expenseCents`: refunds reduce it, transfers are excluded).
- **`src/lib/finance/focus-view.ts`** (pure): `focusSectionView` builds the section's view
  model (`current`, `past`, `hidden` or `prompt`) from goals, accounts and one snapshot;
  `focusSnapshotFrom` gives the snapshot start.
- **`src/lib/finance/one-offs.ts`**: `oneOffs`, `ONE_OFF_RULE` and `merchantKey`, moved from
  the MCP category tool, which imports (and re-exports) them. Behaviour is unchanged.
- **`src/lib/queries/focus-dashboard.ts`**: `getFocusSection(month)` loads goal rows,
  accounts and one `getFinancialSnapshot` from the earliest month needed to today, and
  returns `{ data, error }`.
- **Components** (`src/components/dashboard/focus/`): `FocusSection` (server), `FocusSavedHero`,
  `FocusCategoryCard`, `FocusMonthBar`, `FocusCardStats`, `FocusCardNote`, `FocusStepDown`
  (client; opens the existing target sheet with the suggestion filled in), `FocusTrendSparkline`
  (client, shadcn chart), `FocusPastMonthRow`, `FocusPrompt` (client, dismissed per device in
  `localStorage`) and `FocusSectionSkeleton`.
- **Dashboard:** `<FocusSection month={month} />` sits above the KPI grid in its own
  `Suspense`.

## Notes and deviations

- **Pure view builder.** The plan puts the calc calls in the query module. They live in
  `focus-view.ts` instead so the whole section (current, past, hidden, prompt, upcoming) is
  tested without a database; the query module only does I/O.
- **"This month" estimate:** spend so far plus the last 28 days' daily rate for the days left,
  against the baseline. A straight-line projection from the month alone would turn the
  30 Nov payday shop into a big "saving" for December. Hidden when data is stale or the
  4-week window touches an incomplete month.
- **Short first week:** when a goal starts mid-week and data has reached the start, the week
  runs from the start day and the guide covers the days to Sunday (target × days / days in
  month). Until data reaches the start, the whole week is shown.
- **`classifyShops` without baseline months** (a manual baseline) uses the $200 floor alone.
- **Prompt:** shown for the current month when there are no active goals and none judges the
  month (this covers "no goals ever"). A month whose goals all ended shows nothing.
- **Step-down:** looks at the two calendar months before the viewed month. Both must be
  complete, judged by a goal and under that month's target; the suggestion must be below the
  current target. It opens the target sheet (`FocusGoalSheet` gained `initialTargetCents`).
- **One-off reference:** the dashboard passes the goal's baseline (a median) as the monthly
  reference where the connector uses the baseline months' mean. The rule text is the same.
- **One-off and big-shop merchant names** are the stored names. Brand grouping is PR 0.
- **Visual check:** no browser run. The dashboard needs a Supabase session and the
  `financial_snapshot` RPC. The components were rendered to static HTML with a fixture view
  model to check the wording; see the PR for details.

## Tests (`tests/focus.test.cjs`)

Pace to data through and the stale state; data through by spending accounts; left per week
with many, one and no days left and when over; rolling 28 days across 30 Nov; the 3-month
average skipping incomplete months; weekly window edges (Monday, month boundary, short first
week); `classifyShops` on November's groceries; the saved total (start month in full,
negative, future goal ignored, incomplete month skipped); step-down rules; refunds and
transfers; the one-off move; and the section view's states.
