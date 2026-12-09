import { categoryDebits, classifyShops, dataThrough, monthlySeries } from '@/lib/finance/focus-calc'
import {
  brandBreakdown,
  DETAIL_MONTHS,
  DETAIL_WEEKS,
  habitStats,
  rollingMean,
  weeklyBuckets,
  type BrandRow,
  type DetailTransaction,
  type HabitStats,
  type WeekBucket,
} from '@/lib/finance/focus-detail'
import { goalOnDate, goalsForMonth } from '@/lib/finance/focus-goals'
import type { FocusCategoryRef } from '@/lib/finance/focus-view'
import { accountMonths, unreliableMonths } from '@/lib/finance/month-coverage'
import { addMonths } from '@/lib/finance/months'
import { merchantKey, oneOffs } from '@/lib/finance/one-offs'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import { monthDateRange, prevMonth } from '@/lib/utils/month'
import type { Account, FocusGoal } from '@/types'

/*
 * The focus detail sheet's view model for one category, from its goal rows, the accounts and
 * one snapshot. Pure, so it is tested without a database.
 */

export interface TrendMonth {
  month: string
  spent_cents: number
  /** Top-ups (`lumpy`) or everyday spend (`one_off`): spend less the large purchases. */
  regular_cents: number
  /** Big shops (`lumpy`) or one-offs (`one_off`). */
  large_cents: number
  /** Closed, with data, and no account missing or partial. */
  complete: boolean
  in_progress: boolean
  /** The target of the goal row that judged the month; null before the goal. */
  target_cents: number | null
  /** Mean of the complete months among this one and the 2 before (at least 2). */
  rolling_cents: number | null
}

export interface BrandPeriod {
  month: string
  /** The month is still in progress ("Dec so far"). */
  partial: boolean
  rows: BrandRow[]
}

export interface FocusDetailView {
  category: FocusCategoryRef
  /** The latest goal row: its baseline, style and baseline months drive the sheet. */
  goal: FocusGoal
  through: string | null
  today: string
  months: TrendMonth[]
  /** `YYYY-MM` months where a goal started (not a target change). */
  starts: string[]
  weeks: WeekBucket[]
  brands: BrandPeriod[]
  habits: HabitStats | null
  /** The size from which a purchase counts as a big shop or one-off; null when unknown. */
  large_threshold_cents: number | null
}

/** The latest row for a category: the active one, else the one that ended last. */
export function latestGoalRow(goals: FocusGoal[], categoryId: string): FocusGoal | null {
  const rows = goals
    .filter((g) => g.category_id === categoryId)
    .sort(
      (a, b) =>
        Number(a.ended_on === null) - Number(b.ended_on === null) ||
        a.started_on.localeCompare(b.started_on) ||
        a.created_at.localeCompare(b.created_at)
    )
  return rows[rows.length - 1] ?? null
}

/** The snapshot start: 18 months back (current month included) or the baseline, if older. */
export function detailSnapshotFrom(goal: Pick<FocusGoal, 'baseline_months'>, today: string) {
  const months = [addMonths(today.slice(0, 7), -(DETAIL_MONTHS - 1)), ...goal.baseline_months]
  return `${months.sort()[0]}-01`
}

/**
 * Months where a goal started. A target change ends one row and starts the next on the same
 * day, so a row that continues another is not a start.
 */
export function goalStarts(rows: Pick<FocusGoal, 'started_on' | 'ended_on'>[]): string[] {
  const starts = rows
    .filter(
      (r) =>
        r.started_on !== r.ended_on &&
        !rows.some((o) => o.started_on !== o.ended_on && o.ended_on === r.started_on)
    )
    .map((r) => r.started_on.slice(0, 7))
  return [...new Set(starts)].sort()
}

export function focusDetailView(input: {
  goals: FocusGoal[]
  categoryId: string
  categoryRef: FocusCategoryRef
  accounts: Account[]
  snapshot: Pick<FinancialSnapshot, 'transactions'>
  today: string
  from: string
}): FocusDetailView | null {
  const { goals, categoryId, accounts, snapshot, today, from } = input
  const goal = latestGoalRow(goals, categoryId)
  if (!goal) return null
  const tx = snapshot.transactions as DetailTransaction[]
  const rows = goals.filter((g) => g.category_id === categoryId)
  const current = today.slice(0, 7)
  const unreliable = unreliableMonths(accountMonths(accounts, snapshot, { from, to: today }, today))
  const firstData = tx.reduce<string | null>(
    (min, t) => (min === null || t.date < min ? t.date : min),
    null
  )
  const window = addMonths(current, -(DETAIL_MONTHS - 1))
  const start = firstData && firstData.slice(0, 7) > window ? firstData.slice(0, 7) : window
  const lumpy = goal.style === 'lumpy'
  const baseDebits = goal.baseline_months.flatMap((m) => {
    const r = monthDateRange(m)
    return categoryDebits(tx, categoryId, r.dateFrom, r.dateTo)
  })
  const recurring = new Set(tx.filter((t) => t.is_recurring).map(merchantKey))
  const baseSizes = baseDebits.map((t) => -t.amount_cents)
  const threshold = lumpy
    ? classifyShops([], baseDebits).threshold_cents
    : oneOffs([], baseSizes, goal.baseline_cents, recurring).threshold_cents
  const largeIn = (month: string): number => {
    const r = monthDateRange(month)
    if (lumpy) {
      const shops = classifyShops(categoryDebits(tx, categoryId, r.dateFrom, r.dateTo), baseDebits)
      return shops.big.reduce((s, t) => s - t.amount_cents, 0)
    }
    const monthTx = tx.filter(
      (t) => t.category_id === categoryId && t.date >= r.dateFrom && t.date <= r.dateTo
    )
    const found = oneOffs(monthTx, baseSizes, goal.baseline_cents, recurring)
    return found.items.reduce((s, t) => s - t.amount_cents, 0)
  }

  const series = monthlySeries({
    transactions: tx,
    categoryId,
    from: start,
    to: current,
    today,
    unreliable,
  })
  const rolling = rollingMean(
    series.map((p) => (p.complete ? p.spent_cents : null)),
    3,
    2
  )
  const months: TrendMonth[] = series.map((p, i) => {
    const large = Math.min(largeIn(p.month), Math.max(p.spent_cents, 0))
    return {
      month: p.month,
      spent_cents: p.spent_cents,
      regular_cents: Math.max(p.spent_cents - large, 0),
      large_cents: large,
      complete: p.complete,
      in_progress: p.month === current,
      target_cents: goalsForMonth(rows, p.month)[0]?.target_cents ?? null,
      rolling_cents: rolling[i] ?? null,
    }
  })

  const through = dataThrough(accounts, tx, today)
  const brandPeriod = (month: string): BrandPeriod => {
    const r = monthDateRange(month)
    return {
      month,
      partial: month === current,
      rows: brandBreakdown({
        transactions: tx,
        categoryId,
        from: r.dateFrom,
        to: r.dateTo,
        baselineMonths: goal.baseline_months,
      }),
    }
  }
  return {
    category: input.categoryRef,
    goal,
    through,
    today,
    months,
    starts: goalStarts(rows),
    weeks:
      through === null
        ? []
        : weeklyBuckets({
            transactions: tx,
            categoryId,
            through,
            weeks: DETAIL_WEEKS,
            targetOn: (date) => goalOnDate(rows, categoryId, date)?.target_cents ?? null,
            unreliable,
          }),
    brands: [brandPeriod(current), brandPeriod(prevMonth(current))],
    habits:
      through === null
        ? null
        : habitStats({
            transactions: tx,
            categoryId,
            through,
            baselineMonths: goal.baseline_months,
            lumpy,
            unreliable,
          }),
    large_threshold_cents: threshold,
  }
}
