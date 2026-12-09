# Focus dashboard: build plan for groceries and shopping cut-backs

**Date:** 2026-12-09
**Roadmap:** "Next enhancements" item 8, slices 1 and 2 of
`docs/work/2026-12-09-focus-categories.md`.
**Status:** plan for review. Nothing is built yet.
**Branches (one per PR):** `feature/focus-goals` (slice 1), `feature/focus-dashboard` (slice 2).

## Goal

Help Peter and Megan spend less on Groceries and Shopping, with Dining & Takeaways as an
optional third. Opening Tide should answer three questions in a few seconds:

1. Are we on track this month and this week?
2. Is it getting better since we started?
3. How much have we saved against our old normal?

## Where it goes: on the existing dashboard

`/dashboard` is already the page you land on after login (`auth/callback` and `auth/confirm`
both send you there). Add the Focus section **at the top of `/dashboard`** rather than on a
new page:

- It's the page both of you already open, so it gets seen without changing habits.
- The current dashboard is a month report: KPI cards, a category chart and top merchants.
  Focus is the "how are we tracking right now" view that the dashboard-vs-summary note in the
  roadmap asked for, so it fits there.
- A separate `/focus` page only makes sense if the section outgrows the dashboard. Leave that
  for later.

How the section behaves by month:

| Month selected                | Focus section shows                                                              |
| ----------------------------- | -------------------------------------------------------------------------------- |
| Current month                 | Full section: pace, this week, trend and saved total.                            |
| A past month                  | One compact row per category: result vs target ("$2,310 of $2,400 · on target"). |
| Before the first goal started | Hidden.                                                                          |
| No active goals               | One dismissible prompt: "Pick categories to cut back on →" (links to Budgets).   |

## Data freshness

Today (9 Dec) the newest Shared Spending transaction is dated 7 Dec. December has 29
transactions, and Groceries shows $93 against a $2,200 cap. Measured against "day 9 of 31",
that reads as far under pace, but the likelier reason is that transactions haven't arrived
yet (the bank feed only covers 5 Dec onwards, and live sync is still off).

So in the focus calculations:

- Measure pace against **"data through"**, the latest transaction date across the household's
  spending accounts. Don't measure it against today.
- Show "Data to 7 Dec" on the section header. If data through is more than 3 days old,
  replace "ahead of pace" wording with a neutral "waiting for recent transactions" note.
- When coverage is incomplete (`coverage.complete === false`), never show a win, streak or
  celebration for the affected period. Show "incomplete" instead.

## Slice 1: focus goals (data and settings)

### Proposed change from the roadmap plan: targets live on the goal, not the cap

The roadmap plan makes cap history (slice 0) a prerequisite, because changing a standing cap
rewrites past months. If the focus **target is stored on the goal row** and is versioned, the
dashboard never reads cap history at all:

- A new goal's target defaults to the current cap (or 85% of the baseline if there is no cap).
- Editing a target **ends the current goal row and starts a new one** from today. A past
  month is then judged by the row that was active in it.

That takes slice 0 off the critical path for this feature. It is still worth doing for the
Budgets page and the MCP connector, but it no longer blocks this work. **Decision needed.**

### Migration: `focus_goals`

| Column          | Type        | Notes                                                  |
| --------------- | ----------- | ------------------------------------------------------ |
| id              | uuid PK     | `gen_random_uuid()`                                    |
| household_id    | uuid        | FK → households, RLS by membership like `budgets`      |
| category_id     | uuid        | FK → categories, expense type only (checked in action) |
| baseline_cents  | integer     | Snapshotted at creation, > 0                           |
| baseline_months | text[]      | The `YYYY-MM` months the baseline used (for display)   |
| target_cents    | integer     | > 0                                                    |
| started_on      | date        | Pacific/Auckland date                                  |
| ended_on        | date null   | Null = active                                          |
| created_by      | uuid        | FK → auth.users                                        |
| created_at      | timestamptz | `now()`                                                |

- Partial unique index: one active goal per `(household_id, category_id)` where `ended_on is null`.
- RLS select, insert and update for household members. No delete: ending a goal sets `ended_on`.
- `oauth_read_only` and `oauth_read_only_truncate` triggers (ADR 010), or
  `tests/mcp-database.test.cjs` fails.
- Update `docs/schema/current.md`. The migration runs with the deploy.

### Baseline

- **Median of the last 6 complete months** for the category. Use the median, not the mean,
  so one Costco or furniture month doesn't inflate the "old normal" and turn later luck into
  "savings". Shopping has big one-offs, so this matters there most.
- Complete means a closed month with no gap or partial-month flag. Reuse the checks in
  `src/lib/mcp/coverage.ts` (`accountMonths`). Exclude the current month.
- The sheet shows the months used and the value, and lets you override the value.
- If fewer than 3 complete months are available, ask for a manual baseline.

### UI: Budgets page

- A small "Focus" switch on each expense category row in `BudgetList`. Turning it on opens a
  `Sheet` with: baseline (with its months), target (default as above, editable), and Start.
- Turning it off asks "End this goal?" and sets `ended_on`.
- Show a warning once there are more than 4 active goals.
- Server actions in `src/lib/actions/focus.ts`: `startFocusGoal`, `updateFocusTarget`
  (ends the old row, starts a new one) and `endFocusGoal`, each returning `{ data, error }`.
  Use a controlled `useState` with a hidden input for any `Select` (see CLAUDE.md).

## Slice 2: the dashboard section

### Layout (mobile first, one card per focus category)

The month totals and caps below are real for 9 Dec. The week and saved figures are
illustrative.

```
Focus · Data to 7 Dec                                    Saved vs old normal  $1,140
┌──────────────────────────────────────────────┐  ┌──────────────────────────────┐
│ Groceries                       $93 of $2,200 │  │ Shopping          $173 of $800 │
│ ▓░░░░░░░|░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │  │ ▓▓▓▓░░░|░░░░░░░░░░░░░░░░░░░░░ │
│          ↑ pace for 7 Dec: $497               │  │ Under pace by $8               │
│ This week  $93 of $497   (Mon–Sun)            │  │ This week  $40 of $181         │
│ ▁▃▅▆▅▄▃  baseline ┄┄  target ──               │  │ ▇▅▆▄  incl. 1 one-off ($420)   │
└──────────────────────────────────────────────┘  └──────────────────────────────┘
```

Per category card (`FocusCategoryCard`):

- **Month bar:** spent vs target, with a tick at the pace point
  (`target × dataThroughDay / daysInMonth`). The label reads "Under pace by $X" or
  "Over pace by $X". Use badges `accent` for under, `warn` for 0–15% over and `danger` for
  more than 15% over. Show the number in `font-mono`.
- **This week:** Monday to the data-through date. The weekly target is
  `target × 7 / daysInMonth`, so it is a guide, not a second budget. A week that spans two
  months uses the current month's target. This matters most for Groceries, which is a weekly
  shop.
- **Trend sparkline:** monthly spend from the 3 baseline months before the goal started up
  to now, with the baseline drawn as a dashed line and the target as a solid one. Mark
  incomplete months hollow. Use the shadcn `chart` already in the repo; check the
  `dataviz` skill before writing chart code.
- **One-off note:** "Includes 1 one-off ($420, Harvey Norman)". Move `oneOffs` and
  `ONE_OFF_RULE` out of `src/lib/mcp/tools/category.ts` into
  `src/lib/finance/one-offs.ts` so the MCP tool and the dashboard share one rule. One-offs
  are labelled only; they still count toward the total.

Section header (`FocusSection`):

- **Saved vs old normal** (`font-display` hero number): the sum over **complete months since
  each goal started** of `baseline − actual`. Show it honestly when it's negative: "$210 above
  old normal so far". The current month shows separately as "On track to save about $X this
  month", labelled as an estimate and excluded from the total.
- **Data to {date}** freshness label, as above.

Deliberately left out of v1 (all in the roadmap plan, to follow in a later PR once the core
has been used for a few weeks): on-target week streaks, the first-month-under-target
celebration state, and stepped targets.

### Code shape

| File                                                     | Role                                                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `src/lib/finance/focus-calc.ts`                          | Pure functions: `paceFor`, `weekToDate`, `monthlySeries`, `savedVsBaseline`, `dataThrough`. No I/O.                |
| `src/lib/finance/one-offs.ts`                            | Moved one-off rule (MCP tool imports it from here).                                                                |
| `src/lib/queries/focus.ts`                               | Loads active goals, plus one `getFinancialSnapshot` from the earliest needed month to today, and calls focus-calc. |
| `src/components/dashboard/focus/FocusSection.tsx`        | Server component: header and grid. Renders nothing when there are no goals.                                        |
| `src/components/dashboard/focus/FocusCategoryCard.tsx`   | Bar, week line and one-off note.                                                                                   |
| `src/components/dashboard/focus/FocusTrendSparkline.tsx` | Client chart component.                                                                                            |
| `src/components/dashboard/focus/FocusPastMonthRow.tsx`   | The compact past-month variant.                                                                                    |
| `src/app/(app)/dashboard/DashboardContent.tsx`           | Render `<FocusSection month={month} />` above the KPI grid, with its own `Suspense` skeleton.                      |

All spending figures use the existing rules (`expenseCents`): refunds reduce spend,
transfers are excluded, everything is integer cents in Pacific/Auckland dates. Keep each
component under about 150 lines.

### Tests (`tests/focus.test.cjs`, run by `pnpm test`)

- Pace uses data-through, not today. A stale feed produces the "waiting" state, not "under pace".
- Weekly window: Monday start, crossing a month boundary, a short first week.
- Baseline median excludes partial, gap and current months, and errors under 3 months.
- Saved total counts only complete months since `started_on` and can go negative.
- Target change: a past month reads the goal row that was active then.
- Refunds in a focus category reduce spend, and transfers are ignored.
- One-off rule: existing MCP tests still pass after the move.
- `mcp-database.test.cjs` covers the new table's OAuth triggers.

## Before using it: data hygiene (no code)

From the roadmap plan, worth doing before the first baseline is snapshotted, because the
baseline is frozen at creation:

- Recategorise own-account transfers sitting in Other as Savings Transfer.
- Move The Meadows Centre payments from Other to Childcare.
- Fix the 7 uncategorised December transactions.

None of these touch Groceries or Shopping directly, but they keep the dashboard totals around
the section believable.

## Decisions for Peter and Megan

1. **Placement:** top of `/dashboard` (recommended), or a separate `/focus` page?
2. **Targets on the goal, not the cap:** this drops cap history from the critical path.
   Recommended.
3. **Which categories:** Groceries and Shopping only, or include Dining & Takeaways from the
   start?
4. **Baseline:** median of the last 6 complete months (recommended), or mean?
5. **Targets:** start at the current caps ($2,200 groceries, $800 shopping), or set them on
   the day you start?

## Out of scope for these two PRs

Notifications and the weekly-email section (slice 3), chat, summary and MCP awareness
(slice 4), cap history (slice 0), streaks and celebrations, and per-person attribution.
