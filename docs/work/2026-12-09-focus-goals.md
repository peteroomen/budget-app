# Focus goals (PR 1 of the focus dashboard)

**Date:** 2026-12-09
**Branch:** `feature/focus-goals`
**Roadmap:** "Next enhancements" item 8. Plan: `docs/work/2026-12-09-focus-dashboard.md`
(docs PR #73), section "PR 1: focus goals".
**Status:** built 2026-12-09. The migration runs with the deploy.

## What was built

- **Migration** `20261209000001_focus_goals.sql`: the `focus_goals` table as planned, the
  one-active-goal partial unique index, household RLS (select, insert, update; no delete),
  an expense-category trigger, a history-protection trigger, the `update_focus_target` RPC
  and the ADR 010 `oauth_read_only` triggers. See `docs/schema/current.md` and ADR 011.
- **Baseline** (`src/lib/finance/focus-baseline.ts`): median spend over the last 6 complete
  closed months before the start (looking back up to 12 months), at least 3 months or a manual
  baseline. Complete uses the connector's rules, now shared from
  `src/lib/finance/month-coverage.ts` (the MCP module re-exports them unchanged).
  `defaultFocusTarget` (85%, down to $100) and `defaultFocusStyle` (`lumpy` for Groceries).
- **Goal dates** (`src/lib/finance/focus-goals.ts`): rows cover `[started_on, ended_on)`.
  `goalOnDate`, `goalsForMonth`, `activeFocusGoals`, `isGoalActiveOn`, `focusStartOptions`.
- **Queries** (`src/lib/queries/focus.ts`): `getFocusGoals`, `getActiveFocusGoals`,
  `getFocusGoalsForMonth(month)`.
- **Actions** (`src/lib/actions/focus.ts`), all `{ data, error }`: `previewFocusGoal`,
  `startFocusGoal` (form action), `updateFocusTarget` (RPC, atomic), `endFocusGoal`. The cap
  write goes through `upsertBudget`. `src/lib/ai/budget-tools.ts` is untouched.
- **Budgets page:** a Focus switch per expense category row (`BudgetRow`, split out of
  `BudgetList`). On opens `FocusGoalSheet` (baseline and months, target, start, style, "Also
  set the budget cap"); off asks "End this goal?". The active target shows under the switch
  and opens the sheet to change it. A warning shows above the list past 4 active goals.

## Notes and deviations

- **Real-data baselines differ from the plan's figures.** The plan's $3,068 / $1,248 / $845
  were May–Sep medians. The last 6 complete months on 2026-12-09 are May–Sep and Nov (Oct is
  partial), which gives about $3,190 → $2,700 (Groceries), $1,411 → $1,100 (Shopping) and
  $860 → $700 (Dining & Takeaways). The agreed $2,600 and $1,000 targets are entered by
  editing the target in the sheet. The tests check the rounding with the plan's figures.
- `endFocusGoal` does not touch the budget cap (there is no target to write when a goal
  ends). Start and update take the cap option.
- A target change on a goal that has not started yet updates the row in place instead of
  adding a zero-length row.
- `centsToInput` etc. live in `src/components/budgets/focus/money.ts`; a shadcn `Checkbox`
  was added from the existing `radix-ui` package (no new dependency).

## Tests

- `tests/focus.test.cjs`: baseline skips partial, gap and current months; the 1st-of-next-month
  start uses the same months; under 3 months errors; refunds reduce and transfers are ignored;
  default target rounding; versioning by date and month; the moved coverage helper.
- `tests/focus-database.test.cjs` (PGlite, real migrations): RLS across households, one
  active goal, expense-only, checks, versioned `update_focus_target`, frozen history, no
  deletes, read-only connector tokens and both OAuth triggers.
