import {
  BIG_SHOP_MEDIAN_MULTIPLE,
  BIG_SHOP_MIN_CENTS,
  categoryDebits,
  classifyShops,
} from '@/lib/finance/focus-calc'
import { goalsForMonth } from '@/lib/finance/focus-goals'
import { goalStartedOn } from '@/lib/finance/focus-results'
import type { FinancialSnapshot, FinancialTransaction } from '@/lib/queries/financial-snapshot'
import { monthDateRange } from '@/lib/utils/month'
import type { Category, FocusGoal } from '@/types'
import type { Period } from '../common'
import type { McpData } from '../data'

/*
 * The focus goal part of get_category_detail. For a `lumpy` goal (groceries), purchases are
 * split into big shops and top-ups with the dashboard's `classifyShops`, measured against the
 * goal's own baseline months, so big shops are not called one-offs.
 */

export const BIG_SHOP_RULE = `A big shop is at least the larger of $${BIG_SHOP_MIN_CENTS / 100} and ${BIG_SHOP_MEDIAN_MULTIPLE}× the median purchase in the goal's baseline months; everything smaller is a top-up. Refunds are not shops.`

export interface CategoryFocus {
  lumpy: boolean
  /** Transactions classified as big shops (left out of one-offs). Empty for one_off goals. */
  bigShopIds: Set<string>
  view(
    accounts: Map<string, string>,
    row: (t: FinancialTransaction, accounts: Map<string, string>) => Record<string, unknown>
  ): Record<string, unknown>
}

const total = (rows: FinancialTransaction[]) => rows.reduce((s, t) => s - t.amount_cents, 0)

/** The goal row for the period: the one judging its last month, else the active one. */
function goalFor(goals: FocusGoal[], categoryId: string, period: Period): FocusGoal | null {
  const rows = goals.filter((g) => g.category_id === categoryId)
  return (
    goalsForMonth(rows, period.to.slice(0, 7))[0] ?? rows.find((g) => g.ended_on === null) ?? null
  )
}

export async function categoryFocus(input: {
  data: McpData
  goals: FocusGoal[]
  category: Category
  period: Period
  /** Loaded from `snapshotFrom` to the period's end. */
  snapshot: FinancialSnapshot
  snapshotFrom: string
  /** The category's transactions in the period. */
  target: FinancialTransaction[]
}): Promise<CategoryFocus | null> {
  const { data, goals, category, period, snapshot, snapshotFrom, target } = input
  const goal = goalFor(goals, category.id, period)
  if (!goal) return null
  const summary = {
    style: goal.style,
    target_cents: goal.target_cents,
    target_since: goal.started_on,
    started_on: goalStartedOn(goals, goal),
    ended_on: goal.ended_on,
    baseline_cents: goal.baseline_cents,
    baseline_months: goal.baseline_months,
  }
  if (goal.style !== 'lumpy') return { lumpy: false, bigShopIds: new Set(), view: () => summary }

  // The goal's baseline months may lie before this tool's own comparison window.
  const months = goal.baseline_months
  const first = months[0] ? monthDateRange(months[0]).dateFrom : null
  const source =
    first !== null && first < snapshotFrom
      ? await data.snapshot(first, monthDateRange(months[months.length - 1]!).dateTo)
      : snapshot
  const baseDebits = months.flatMap((m) => {
    const r = monthDateRange(m)
    return categoryDebits(source.transactions, category.id, r.dateFrom, r.dateTo)
  })
  const shops = classifyShops(
    categoryDebits(target, category.id, period.from, period.to),
    baseDebits
  )
  return {
    lumpy: true,
    bigShopIds: new Set(shops.big.map((t) => t.id)),
    view: (accounts, row) => ({
      ...summary,
      shops: {
        rule: BIG_SHOP_RULE,
        threshold_cents: shops.threshold_cents,
        big_shops: {
          count: shops.big.length,
          total_cents: total(shops.big),
          items: shops.big.map((t) => row(t, accounts)),
        },
        top_ups: {
          count: shops.top_ups.length,
          total_cents: total(shops.top_ups),
          average_cents: shops.top_ups.length
            ? Math.round(total(shops.top_ups) / shops.top_ups.length)
            : null,
        },
        note: 'Lumpy goals come in big shops and top-ups. A big shop is normal shopping, not a one-off; compare big-shop and top-up totals with earlier months instead.',
      },
    }),
  }
}
