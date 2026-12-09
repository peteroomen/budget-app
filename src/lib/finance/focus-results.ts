import { categorySpend, type FocusTransaction } from '@/lib/finance/focus-calc'
import { goalsForMonth } from '@/lib/finance/focus-goals'
import { monthDateRange } from '@/lib/utils/month'
import type { Category, FocusGoal, FocusStyle } from '@/types'

/*
 * One month's result per focus goal, for Claude: the monthly recap and the connector's
 * budget-vs-actual tool. Pure. Each month is judged by the goal row that was active then, and
 * a month that is in progress or incomplete is never reported as under or over target.
 */

export type FocusResultState = 'under_target' | 'over_target' | 'in_progress' | 'incomplete'

export interface FocusMonthResult {
  category_id: string
  category: string
  style: FocusStyle
  /** When the goal began (the first row of an unbroken chain of target changes). */
  started_on: string
  /** When the target used for this month took effect (later than started_on after a change). */
  target_since: string
  baseline_cents: number
  /** Months the old normal was the median of; empty for a manual baseline. */
  baseline_months: string[]
  target_cents: number
  actual_cents: number
  /** actual − target: negative is under target. */
  vs_target_cents: number
  /** actual − old normal: negative is below the old normal. */
  vs_baseline_cents: number
  /** Closed, with no missing or partial statements. Only complete months are results. */
  complete: boolean
  result: FocusResultState
}

type GoalRow = Pick<
  FocusGoal,
  | 'category_id'
  | 'started_on'
  | 'ended_on'
  | 'created_at'
  | 'baseline_cents'
  | 'baseline_months'
  | 'target_cents'
  | 'style'
>

/**
 * The goal's start: walks back through rows a target change ended on the day this one began.
 * A goal that was ended and later restarted starts again from its new row.
 */
export function goalStartedOn(rows: GoalRow[], row: GoalRow): string {
  let current = row
  for (let guard = 0; guard < rows.length; guard++) {
    const previous = rows.find(
      (g) =>
        g.category_id === current.category_id &&
        g.ended_on === current.started_on &&
        g !== current &&
        g.started_on < current.started_on
    )
    if (!previous) break
    current = previous
  }
  return current.started_on
}

export function focusMonthResults(input: {
  goals: GoalRow[]
  categories: Pick<Category, 'id' | 'name'>[]
  transactions: FocusTransaction[]
  month: string
  today: string
  /** The month is closed and every account's statement covers it. */
  complete: boolean
}): FocusMonthResult[] {
  const { goals, categories, transactions, month, today, complete } = input
  const { dateFrom, dateTo } = monthDateRange(month)
  const inProgress = month >= today.slice(0, 7)
  return goalsForMonth(goals, month)
    .map((row) => {
      const actual = categorySpend(transactions, row.category_id, dateFrom, dateTo)
      const judged = complete && !inProgress
      return {
        category_id: row.category_id,
        category: categories.find((c) => c.id === row.category_id)?.name ?? 'Category',
        style: row.style,
        started_on: goalStartedOn(goals, row),
        target_since: row.started_on,
        baseline_cents: row.baseline_cents,
        baseline_months: row.baseline_months,
        target_cents: row.target_cents,
        actual_cents: actual,
        vs_target_cents: actual - row.target_cents,
        vs_baseline_cents: actual - row.baseline_cents,
        complete: judged,
        result: inProgress
          ? 'in_progress'
          : !judged
            ? 'incomplete'
            : actual <= row.target_cents
              ? 'under_target'
              : 'over_target',
      } satisfies FocusMonthResult
    })
    .sort((a, b) => a.category.localeCompare(b.category))
}
