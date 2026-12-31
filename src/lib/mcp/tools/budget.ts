import { z } from 'zod'
import { budgetState, expenseCents } from '@/lib/finance/amounts'
import { budgetsWithActuals, capTargets } from '@/lib/finance/budget-calc'
import { isValidMonth, monthStatus } from '@/lib/utils/month'
import { ToolError, money, resolvePeriod } from '../common'
import { coverageFor } from '../coverage'
import type { McpData } from '../data'
import { FOCUS_NOTE, focusGoalsView } from './budget-focus'
import { defineTool } from './types'

/** Caps became standing values on 2026-08-31; earlier months have archived monthly caps. */
export const LAST_ARCHIVED_MONTH = '2026-08'

export interface CapView {
  cap_cents: number | null
  archived_cap_cents?: number | null
  cap_source: 'standing' | 'archived_monthly'
  cap_note?: string
}

/** The cap that applies to a month: archived when one was recorded, else the standing cap. */
export async function capsForMonth(
  data: McpData,
  month: string
): Promise<
  (categoryId: string, standing: number | null) => CapView & { effective: number | null }
> {
  const archived = month <= LAST_ARCHIVED_MONTH ? await data.archivedCaps(month) : null
  return (categoryId, standing) => {
    if (!archived) return { cap_cents: standing, cap_source: 'standing', effective: standing }
    const old = archived.get(categoryId)
    return old === undefined
      ? {
          cap_cents: standing,
          archived_cap_cents: null,
          cap_source: 'standing',
          cap_note: 'Monthly cap not recorded for this month; showing the current standing cap.',
          effective: standing,
        }
      : {
          cap_cents: standing,
          archived_cap_cents: old,
          cap_source: 'archived_monthly',
          effective: old,
        }
  }
}

export const getBudgetVsActual = defineTool({
  name: 'get_budget_vs_actual',
  title: 'Budget vs actual',
  description:
    'Each expense category for a month: cap, actual spend (refunds reduce it, transfers excluded), remaining and state. For the month in progress also pace and a labelled projection. Months up to 2026-08 also show the archived monthly cap. Also each focus goal (cut-back target) that judged the month: target, old normal, start and result.',
  inputSchema: { month: z.string().describe('YYYY-MM') },
  async run({ month }, { data, today }) {
    if (!isValidMonth(month)) throw new ToolError('invalid_input', 'month must be YYYY-MM')
    const period = resolvePeriod({ month }, 31)
    const [snapshot, accounts, capFor, goals] = await Promise.all([
      data.snapshot(period.from, period.to),
      data.accounts(),
      capsForMonth(data, month),
      data.focusGoals(),
    ])
    const status = monthStatus(month, new Date(`${today}T00:00:00Z`))
    const fraction =
      status.status === 'in_progress' ? status.dayOfMonth! / status.daysInMonth! : null
    const rows = budgetsWithActuals(snapshot)
      .map(({ category, budget, actual_cents }) => {
        const cap = capFor(category.id, budget?.amount_cents ?? null)
        const { effective, ...capView } = cap
        const state = budgetState(actual_cents, effective)
        return {
          category_id: category.id,
          category: category.name,
          ...capView,
          actual_cents,
          actual: money(actual_cents),
          remaining_cents: effective === null ? null : effective - actual_cents,
          state: state.over
            ? 'over'
            : state.at
              ? 'at_cap'
              : state.approaching
                ? 'approaching'
                : effective === null
                  ? 'no_cap'
                  : 'under',
          percent: state.percent,
          ...(fraction !== null && effective !== null
            ? {
                pace_cents: Math.round(effective * fraction),
                projected_cents_estimate: fraction > 0 ? Math.round(actual_cents / fraction) : null,
              }
            : {}),
        }
      })
      .sort((a, b) => b.actual_cents - a.actual_cents)
    const uncategorised = snapshot.transactions
      .filter((t) => !t.category_id)
      .reduce((s, t) => s + expenseCents(t.amount_cents, null), 0)
    const capped = rows.filter((r) => (r.archived_cap_cents ?? r.cap_cents) !== null)
    const coverage = await coverageFor(data, accounts, snapshot, period, today)
    const focusGoals = await focusGoalsView({
      data,
      goals,
      snapshot,
      accounts,
      month,
      today,
      coverage,
    })
    return {
      result: {
        month,
        status: status.status,
        ...(status.status === 'in_progress'
          ? { day: status.dayOfMonth, days_in_month: status.daysInMonth }
          : {}),
        categories: rows,
        totals: {
          capped_cap_cents: capped.reduce(
            (s, r) => s + (r.archived_cap_cents ?? r.cap_cents ?? 0),
            0
          ),
          capped_actual_cents: capped.reduce((s, r) => s + r.actual_cents, 0),
          uncapped_actual_cents: rows
            .filter((r) => !capped.includes(r))
            .reduce((s, r) => s + r.actual_cents, 0),
          uncategorised_spend_cents: uncategorised,
        },
        focus_goals: focusGoals,
        notes: [
          'Caps are standing values that apply to every month since 2026-09.',
          'Uncategorised spending has no cap and is listed separately.',
          ...(focusGoals.length ? [FOCUS_NOTE] : []),
        ],
        coverage,
      },
      rows: rows.length,
      logParams: { month },
    }
  },
})

export const listCategories = defineTool({
  name: 'list_categories',
  title: 'Categories',
  description: 'All categories with their type (expense, income, transfer) and standing cap.',
  inputSchema: {},
  async run(_args, { data, today }) {
    const { categories, budgets } = await data.snapshot(today, today)
    const caps = new Map(capTargets(categories, budgets).map((c) => [c.id, c.capCents]))
    const result = categories
      .map((c) => ({ id: c.id, name: c.name, type: c.type, cap_cents: caps.get(c.id) ?? null }))
      .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
    return { result: { categories: result }, rows: result.length, logParams: {} }
  },
})
