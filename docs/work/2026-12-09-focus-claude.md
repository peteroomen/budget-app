# Focus goals for Claude: chat, recap and connector (PR 5 of the focus dashboard)

**Date:** 2026-12-09
**Branch:** `feature/focus-claude` (stacked on `feature/focus-dashboard`, PR #76)
**Roadmap:** "Next enhancements" item 8. Plan: `docs/work/2026-12-09-focus-dashboard.md`
(docs PR #73), section "PR 5: Claude awareness".
**Status:** built 2026-12-09. No migration. No new write path.

## What was built

- **`src/lib/finance/focus-results.ts`** (pure): `focusMonthResults` gives each goal that
  judged a month (by the row active then) its actual, target, old normal and a result:
  `under_target`, `over_target`, `in_progress` or `incomplete`. Only a closed, complete month
  is under or over. `goalStartedOn` follows target-change rows back to the goal's start.
- **Chat** (`src/lib/ai/focus-context.ts`, `src/lib/queries/chat-context.ts`): a compact
  "Focus goals" block for active goals, built from the dashboard's own view model
  (`getFocusSection`), so chat and dashboard agree. Per goal: old normal and its months,
  target (and since when), goal start, month to date vs target and pace to data-through,
  left and per week, last 4 weeks and 3-month average vs old normal, this week's purchases
  (big shops and top-ups for lumpy goals), earlier big shops, one-offs and the step-down
  hint. Header: data-through (with a STALE instruction when it is over 3 days old), the
  saved total and the labelled estimate. Upcoming goals show terms and spend so far only.
  Under 2,000 characters for two goals (a test checks). Omitted with no active goals; a load failure says
  "could not be loaded" instead of failing the chat.
- **Chat system prompt** (`src/app/api/chat/route.ts`): answer focus questions against the
  goal; pace is to the data-through date; never call stale, partial or month-to-date data a
  win; a big shop in a lumpy goal is not a blowout; targets can only be suggested in words
  (setBudgetCap does not set them). No tool was added, and `setBudgetCap`/`clearBudgetCap`
  still have no `execute` (ADR 006).
- **Monthly recap**: `SummaryContext.focusGoals` (from `summaryFromSnapshot`'s new optional
  `focus` input), a "Focus goals" block in `buildSummaryPrompt`, and a nullable `focusNote`
  in the recap schema, rendered by `SummaryFocusCard` (Claude's note plus each goal's
  figures and a result badge). `parseSummary` accepts recaps without `focusNote`.
- **Connector** (read-only, ADR 010):
  - `McpData.focusGoals()` reads `focus_goals` with the token's RLS-scoped client.
  - `get_budget_vs_actual` returns `focus_goals` for the month (target from the row active
    then, `target_since`, `started_on`, baseline and months, actual, vs target, vs old normal,
    `complete`, `result`; for the month in progress also `data_through`, `pace_cents`,
    `pace_state` and `left_cents`) and a note on how to read them.
  - `get_category_detail` returns `focus_goal` for a category with a goal. For a `lumpy` goal
    it splits the period's purchases with `classifyShops` against the goal's baseline months
    (one extra snapshot when those months are before the comparison window), and leaves big
    shops out of `one_offs` with a note saying so.
  - Server instructions mention focus goals. The audit log is unchanged: the same ten tools
    and the same structured params.

## Notes and deviations

- **No `get_focus_goals` tool.** The connector's tool names are an allowlist in
  `log_mcp_call` (migration `20261208000001`), so an eleventh tool needs a migration, and
  sibling focus PRs are being built in parallel. Month results and category detail already
  cover the questions; a tool can be added later with its own migration if a "list my
  goals" question comes up.
- **Completeness for the connector and the recap** uses the dashboard rule (closed, with
  data, no account missing or partial) over a 6-month look-back, because a single month
  can't show a statement that stops early (July in the MCP fixture). The connector also
  requires its own coverage block to be complete. With goals, the recap's snapshot starts
  6 months back; without goals it is unchanged.
- **Chat focus is the current month only** (the chat always uses it). It costs one extra
  snapshot query per message, and only when there are active goals.
- The weekly email (`buildWeeklyDigest`) calls `summaryFromSnapshot` without focus input,
  so it is unchanged; PR 4 owns the email's focus section.

## Tests

- `tests/focus-claude.test.cjs`: chat block wording and figures from the section view,
  stale data withholding pace, error and empty cases, target-change dates, `goalStartedOn`,
  `focusMonthResults` (complete, incomplete, in progress, before start), and the recap
  prompt and data for a complete month.
- `tests/queries.test.cjs`: `getSummaryContext` includes focus results (a partial month is
  `incomplete`); `getChatContext` includes the block for active goals, says when data is
  stale, and omits it with no goals or only ended goals.
- `tests/mcp-tools.test.cjs`: `focus_goals` across target changes (Oct, Nov), a partial
  month (July), the month in progress with stale pace, the audit log entries; lumpy
  category detail (big shops vs top-ups, no big shop in `one_offs`, the extra baseline
  snapshot) and a `one_off` goal keeping the one-off rule. Existing MCP tests unchanged.
- `tests/finance.test.cjs`: `parseSummary` with and without `focusNote`.
