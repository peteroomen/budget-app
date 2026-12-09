# ADR 011: Focus targets live on a versioned goal row, separate from standing caps

Date: 2026-12-09
Status: Accepted

## Context

Focus goals (roadmap item 8) let the household pick a few expense categories to cut back on,
with a baseline ("old normal") and a monthly target. Progress over time only means something
if a past month is judged against the target that applied then.

Budget caps are global standing values (ADR 003). Changing a cap rewrites how every month
since 2026-09 reads. The first plan made cap history (`budget_cap_history`) a prerequisite for
focus goals, so that the dashboard could look up the cap in force in each month.

## Decision

- The target is stored on a `focus_goals` row, next to the baseline, style and start date.
  The standing cap stays a separate thing.
- Rows are versioned. A row covers `[started_on, ended_on)`. Changing a target ends the active
  row today and inserts a new row from today with the same baseline and style, in one
  database function (`update_focus_target`), so there is never zero or two active rows. A
  goal that has not started yet has no history, so its target changes in place.
- History is append-only: rows are never deleted (no delete policy or grant), an ended row
  cannot change, and a trigger blocks editing a started row's target outside the function.
- A month is judged by the row that started last among those active on any day of it.
- The start sheet offers "Also set the budget cap to this" (ticked by default). It writes the
  standing cap through the existing `upsertBudget` action from the Budgets page UI. This is a
  human click, not a chat tool, so ADR 006 is unaffected and `budget-tools.ts` is untouched.
- The baseline is the median of the last 6 complete closed months, using the same
  completeness rules as the Claude connector (moved to `src/lib/finance/month-coverage.ts`).
  It is snapshotted on the row so later data never moves it.

## Consequences

- The focus dashboard never needs cap history; cap history is still worth doing for the
  Budgets page and the connector, but it no longer blocks this work.
- The target and the cap can drift apart if someone edits the cap directly. The sheet keeps
  them in step by default; the dashboard reads the target, not the cap.
- Every target change adds a row. For two people changing a few targets a year this is tiny.
- Ending a goal leaves the cap as it is. Putting a cap back is a separate, explicit edit.
