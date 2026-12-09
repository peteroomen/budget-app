import { addDays } from '@/lib/bank/akahu'
import { activeFocusGoals, goalsForMonth } from '@/lib/finance/focus-goals'
import {
  bigShopDays,
  categoryDebits,
  categorySpend,
  classifyShops,
  dataThrough,
  isStale,
  leftToSpend,
  monthlySeries,
  monthSavingEstimate,
  paceFor,
  purchaseStats,
  rolling28,
  savedVsBaseline,
  stepDownSuggestion,
  threeMonthAverage,
  weekToDate,
  type FocusPace,
  type LeftToSpend,
  type MonthlyPoint,
  type PurchaseStats,
  type Rolling28,
  type SavedVsBaseline,
  type StepDown,
  type ThreeMonthAverage,
  type WeekToDate,
} from '@/lib/finance/focus-calc'
import { accountMonths, unreliableMonths } from '@/lib/finance/month-coverage'
import { addMonths } from '@/lib/finance/months'
import { merchantKey, oneOffs } from '@/lib/finance/one-offs'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import { monthDateRange } from '@/lib/utils/month'
import type { Account, Category, FocusGoal } from '@/types'

/*
 * Builds the dashboard Focus section's view model from goals, accounts and one snapshot.
 * Pure, so the whole section can be tested without a database.
 */

/** Months of history loaded before the viewed month (3-month average, coverage checks). */
export const FOCUS_HISTORY_MONTHS = 12
/** Months before a goal started that its sparkline shows. */
export const FOCUS_SPARK_LEAD_MONTHS = 3

export type FocusCategoryRef = Pick<Category, 'id' | 'name' | 'color'>
export type FocusSeriesPoint = MonthlyPoint & { target_cents: number | null }

export interface FocusWeek extends WeekToDate {
  purchases: PurchaseStats
  /** `lumpy` goals only: this week's purchases split by size. */
  big_shops: number | null
  top_ups: number | null
}

export interface FocusCardView {
  goal: FocusGoal
  category: FocusCategoryRef
  /** The goal starts after today: show baseline, target, start and spend so far only. */
  upcoming: boolean
  spent_cents: number
  pace: FocusPace
  left: LeftToSpend
  rolling: Rolling28 | null
  three_month: ThreeMonthAverage | null
  week: FocusWeek | null
  series: FocusSeriesPoint[]
  /** `one_off` goals: this month's one-offs. */
  one_offs: { date: string; merchant: string; amount_cents: number }[] | null
  /** `lumpy` goals: big shops in the last 4 weeks that fell before this month. */
  earlier_big_shops: { date: string; cents: number }[] | null
  big_shop_threshold_cents: number | null
  step_down: StepDown | null
  /** This month's estimated saving vs the old normal; null when it can't be estimated. */
  estimate_cents: number | null
}

export interface FocusPastRowView {
  goal: FocusGoal
  category: FocusCategoryRef
  spent_cents: number
  complete: boolean
}

export type FocusSectionView =
  | { kind: 'hidden' }
  | { kind: 'prompt' }
  | { kind: 'past'; month: string; rows: FocusPastRowView[] }
  | {
      kind: 'current'
      month: string
      through: string | null
      stale: boolean
      saved: SavedVsBaseline
      estimate_cents: number | null
      cards: FocusCardView[]
    }

/** The snapshot range the section needs, from the earliest month any figure reads to today. */
export function focusSnapshotFrom(goals: FocusGoal[], month: string): string {
  const months = [addMonths(month, -FOCUS_HISTORY_MONTHS)]
  for (const g of goals) {
    months.push(addMonths(g.started_on.slice(0, 7), -FOCUS_SPARK_LEAD_MONTHS))
    if (g.baseline_months[0]) months.push(g.baseline_months[0])
  }
  return `${months.sort()[0]}-01`
}

function categoryRef(categories: Category[], id: string): FocusCategoryRef {
  const c = categories.find((x) => x.id === id)
  return { id, name: c?.name ?? 'Category', color: c?.color ?? null }
}

export function focusSectionView(input: {
  goals: FocusGoal[]
  accounts: Account[]
  snapshot: Pick<FinancialSnapshot, 'transactions' | 'categories'>
  month: string
  today: string
  from: string
}): FocusSectionView {
  const { goals, accounts, snapshot, month, today, from } = input
  const current = today.slice(0, 7)
  if (month > current) return { kind: 'hidden' }
  const judging = goalsForMonth(goals, month)
  const tx = snapshot.transactions
  const unreliable = unreliableMonths(accountMonths(accounts, snapshot, { from, to: today }, today))
  const seriesFor = (categoryId: string) =>
    monthlySeries({
      transactions: tx,
      categoryId,
      from: from.slice(0, 7),
      to: current,
      today,
      unreliable,
    })

  if (month < current) {
    if (!judging.length) return { kind: 'hidden' }
    const rows = judging.map((goal) => {
      const point = seriesFor(goal.category_id).find((p) => p.month === month)
      return {
        goal,
        category: categoryRef(snapshot.categories, goal.category_id),
        spent_cents: point?.spent_cents ?? 0,
        complete: point?.complete ?? false,
      }
    })
    return { kind: 'past', month, rows }
  }

  const upcoming = activeFocusGoals(goals).filter(
    (g) => g.started_on > today && !judging.some((j) => j.category_id === g.category_id)
  )
  const shown = [...judging, ...upcoming]
  if (!shown.length) return activeFocusGoals(goals).length ? { kind: 'hidden' } : { kind: 'prompt' }

  const through = dataThrough(accounts, tx, today)
  const stale = isStale(through, today)
  const seriesByCategory = new Map<string, MonthlyPoint[]>()
  for (const g of goals)
    if (!seriesByCategory.has(g.category_id))
      seriesByCategory.set(g.category_id, seriesFor(g.category_id))

  const cards = shown.map((goal): FocusCardView => {
    const series = seriesByCategory.get(goal.category_id) ?? []
    const rows = goals.filter((g) => g.category_id === goal.category_id)
    const targetFor = (m: string) => goalsForMonth(rows, m)[0]?.target_cents ?? null
    const category = categoryRef(snapshot.categories, goal.category_id)
    return cardView({ goal, category, series, targetFor, tx, through, month, today, unreliable })
  })
  const estimates = cards.map((c) => c.estimate_cents).filter((c): c is number => c !== null)
  return {
    kind: 'current',
    month,
    through,
    stale,
    saved: savedVsBaseline({ goals, seriesByCategory, today }),
    estimate_cents: estimates.length ? estimates.reduce((s, c) => s + c, 0) : null,
    cards,
  }
}

/** This month's one-offs for a `one_off` goal, by the shared rule the connector uses. */
function monthOneOffs(
  goal: FocusGoal,
  tx: FinancialSnapshot['transactions'],
  month: string,
  baseDebits: { amount_cents: number }[]
): FocusCardView['one_offs'] {
  const { dateFrom, dateTo } = monthDateRange(month)
  const recurring = new Set(tx.filter((t) => t.is_recurring).map(merchantKey))
  const monthTx = tx.filter(
    (t) => t.category_id === goal.category_id && t.date >= dateFrom && t.date <= dateTo
  )
  const found = oneOffs(
    monthTx,
    baseDebits.map((t) => -t.amount_cents),
    goal.baseline_cents,
    recurring
  )
  return found.items
    .map((t) => ({ date: t.date, merchant: merchantKey(t), amount_cents: -t.amount_cents }))
    .sort((a, b) => b.amount_cents - a.amount_cents)
}

function cardView(input: {
  goal: FocusGoal
  category: FocusCategoryRef
  series: MonthlyPoint[]
  targetFor: (month: string) => number | null
  tx: FinancialSnapshot['transactions']
  through: string | null
  month: string
  today: string
  unreliable: Set<string>
}): FocusCardView {
  const { goal, category, series, targetFor, tx, through, month, today, unreliable } = input
  const categoryId = goal.category_id
  const { dateFrom, dateTo } = monthDateRange(month)
  const spent = categorySpend(tx, categoryId, dateFrom, dateTo)
  const target = goal.target_cents
  const upcoming = goal.started_on > today
  const pace = paceFor({ targetCents: target, spentCents: spent, month, through, today })
  const left = leftToSpend({ targetCents: target, spentCents: spent, month, through })
  const sparkFrom = addMonths(goal.started_on.slice(0, 7), -FOCUS_SPARK_LEAD_MONTHS)
  const baseDebits = goal.baseline_months.flatMap((m) => {
    const r = monthDateRange(m)
    return categoryDebits(tx, categoryId, r.dateFrom, r.dateTo)
  })
  const rolling =
    through === null
      ? null
      : rolling28({
          transactions: tx,
          categoryId,
          through,
          baselineCents: goal.baseline_cents,
          incompleteMonths: unreliable,
        })
  let week: FocusWeek | null = null
  let earlier: FocusCardView['earlier_big_shops'] = null
  let threshold: number | null = null
  if (through !== null) {
    const w = weekToDate({
      transactions: tx,
      categoryId,
      through,
      month,
      targetCents: target,
      startedOn: goal.started_on,
    })
    const purchases = purchaseStats({
      transactions: tx,
      categoryId,
      from: w.from,
      to: w.to,
      baselineMonths: goal.baseline_months,
    })
    const lumpy = goal.style === 'lumpy'
    const shops = classifyShops(categoryDebits(tx, categoryId, w.from, w.to), baseDebits)
    week = {
      ...w,
      purchases,
      big_shops: lumpy ? shops.big.length : null,
      top_ups: lumpy ? shops.top_ups.length : null,
    }
    if (lumpy && rolling) {
      const before = rolling.from < dateFrom ? addDays(dateFrom, -1) : null
      const earlierDebits = before ? categoryDebits(tx, categoryId, rolling.from, before) : []
      const classes = classifyShops(earlierDebits, baseDebits)
      threshold = classes.threshold_cents
      earlier = bigShopDays(classes.big)
    }
  }
  const usable = !upcoming && pace.state !== 'waiting' && rolling !== null && !rolling.incomplete
  return {
    goal,
    category,
    upcoming,
    spent_cents: spent,
    pace,
    left,
    rolling,
    three_month: threeMonthAverage(series, month, goal.baseline_cents),
    week,
    series: series
      .filter((p) => p.month >= sparkFrom && p.month <= month)
      .map((p) => ({ ...p, target_cents: targetFor(p.month) })),
    one_offs:
      goal.style === 'one_off' && !upcoming ? monthOneOffs(goal, tx, month, baseDebits) : null,
    earlier_big_shops: earlier,
    big_shop_threshold_cents: threshold,
    step_down: upcoming
      ? null
      : stepDownSuggestion({ series, targetFor, currentTargetCents: target, currentMonth: month }),
    estimate_cents:
      usable && rolling
        ? monthSavingEstimate({
            baselineCents: goal.baseline_cents,
            spentCents: spent,
            rolling,
            daysLeft: left.days_left,
          })
        : null,
  }
}
