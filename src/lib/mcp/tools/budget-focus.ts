import { dataThrough, paceFor } from '@/lib/finance/focus-calc'
import { goalsForMonth } from '@/lib/finance/focus-goals'
import { focusMonthResults } from '@/lib/finance/focus-results'
import { accountMonths, unreliableMonths } from '@/lib/finance/month-coverage'
import { addMonths } from '@/lib/finance/months'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import { monthDateRange } from '@/lib/utils/month'
import type { Account, FocusGoal } from '@/types'
import type { Coverage } from '../coverage'
import type { McpData } from '../data'

/*
 * The focus goal part of get_budget_vs_actual: each goal that judged the month, by the row
 * active then, with its result. Read-only, like every connector tool.
 */

export const FOCUS_NOTE =
  'focus_goals are cut-back targets on a few categories, separate from caps. Each month is judged by the target active then, against the old normal (baseline: the median of earlier complete months). Only result under_target or over_target is a result; in_progress and incomplete months are not wins or savings. Pace for the month in progress is measured to data_through, not today.'

/** Months of history used to tell a partial statement from a quiet month. */
const LOOKBACK_MONTHS = 6

/**
 * A closed month is complete when the tool's coverage is clean and, against the months before
 * it, no account is missing or partial (the dashboard's rule). One month alone can't show a
 * statement that stops early, so this reads a short look-back.
 */
async function monthComplete(
  data: McpData,
  accounts: Account[],
  month: string,
  today: string,
  coverage: Coverage
): Promise<boolean> {
  if (month >= today.slice(0, 7) || !coverage.complete) return false
  const from = `${addMonths(month, -LOOKBACK_MONTHS)}-01`
  const to = monthDateRange(month).dateTo
  const history = await data.snapshot(from, to)
  return !unreliableMonths(accountMonths(accounts, history, { from, to }, today)).has(month)
}

export async function focusGoalsView(input: {
  data: McpData
  goals: FocusGoal[]
  snapshot: FinancialSnapshot
  accounts: Account[]
  month: string
  today: string
  coverage: Coverage
}) {
  const { data, goals, snapshot, accounts, month, today, coverage } = input
  if (!goalsForMonth(goals, month).length) return []
  const results = focusMonthResults({
    goals,
    categories: snapshot.categories,
    transactions: snapshot.transactions,
    month,
    today,
    complete: await monthComplete(data, accounts, month, today, coverage),
  })
  const through = dataThrough(accounts, snapshot.transactions, today)
  return results.map((r) => {
    if (r.result !== 'in_progress' || month !== today.slice(0, 7)) return r
    const pace = paceFor({
      targetCents: r.target_cents,
      spentCents: r.actual_cents,
      month,
      through,
      today,
    })
    return {
      ...r,
      data_through: through,
      pace_cents: pace.pace_cents,
      pace_state: pace.state,
      left_cents: r.target_cents - r.actual_cents,
    }
  })
}
