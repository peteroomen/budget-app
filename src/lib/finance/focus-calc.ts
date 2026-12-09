import { addDays } from '@/lib/bank/akahu'
import { expenseCents } from '@/lib/finance/amounts'
import { goalsForMonth } from '@/lib/finance/focus-goals'
import { median, monthsIn } from '@/lib/finance/months'
import type { FinancialTransaction } from '@/lib/queries/financial-snapshot'
import { monthDateRange, nextMonth, prevMonth } from '@/lib/utils/month'
import type { Account, FocusGoal } from '@/types'

/*
 * Focus dashboard maths. Pure: no I/O, integer cents, Pacific/Auckland `YYYY-MM-DD` dates.
 * Spend follows the app's rules (`expenseCents`): refunds reduce it, transfers are excluded.
 * Pace and windows are measured to "data through" (the latest transaction), never to today,
 * because bank transactions settle a day or two late.
 */

export type FocusTransaction = Pick<
  FinancialTransaction,
  'account_id' | 'date' | 'amount_cents' | 'category_id'
> & { category: Pick<NonNullable<FinancialTransaction['category']>, 'type'> | null }

type Debit = Pick<FinancialTransaction, 'amount_cents'>

/** Data older than this many days reads as "waiting for recent transactions", not pace. */
export const FOCUS_STALE_DAYS = 3
/** A big shop is at least this much, whatever the baseline median says. */
export const BIG_SHOP_MIN_CENTS = 20_000
/** ...and at least this multiple of the baseline months' median debit. */
export const BIG_SHOP_MEDIAN_MULTIPLE = 2.5
/** Average days in a month, to scale a monthly baseline to 28 days. */
export const DAYS_PER_MONTH = 30.4
/** Step-down suggestions round up to this. */
export const STEP_DOWN_ROUND_CENTS = 5_000

/** Calendar days from `from` to `to` (0 on the same day; negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)
}

export function daysInMonth(month: string): number {
  return Number(monthDateRange(month).dateTo.slice(8))
}

/** Monday on or before the date (weeks run Monday to Sunday). */
export function mondayOf(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7))
}

/** Spend in a category over an inclusive date range. */
export function categorySpend(
  transactions: FocusTransaction[],
  categoryId: string,
  from: string,
  to: string
): number {
  let sum = 0
  for (const t of transactions)
    if (t.category_id === categoryId && t.date >= from && t.date <= to)
      sum += expenseCents(t.amount_cents, t.category?.type)
  return sum
}

/** Debits (purchases) in a category over an inclusive range; refunds and transfers left out. */
export function categoryDebits<T extends FocusTransaction>(
  transactions: T[],
  categoryId: string,
  from: string,
  to: string
): T[] {
  return transactions.filter(
    (t) =>
      t.category_id === categoryId &&
      t.date >= from &&
      t.date <= to &&
      t.amount_cents < 0 &&
      expenseCents(t.amount_cents, t.category?.type) > 0
  )
}

/**
 * The latest transaction date across the household's spending accounts (all accounts when
 * none is marked spending), never after today. Null with no transactions.
 */
export function dataThrough(
  accounts: Pick<Account, 'id' | 'type'>[],
  transactions: Pick<FinancialTransaction, 'account_id' | 'date'>[],
  today: string
): string | null {
  const spending = accounts.filter((a) => a.type === 'spending')
  const ids = new Set((spending.length ? spending : accounts).map((a) => a.id))
  let latest: string | null = null
  for (const t of transactions)
    if (ids.has(t.account_id) && t.date <= today && (latest === null || t.date > latest))
      latest = t.date
  return latest
}

export function isStale(through: string | null, today: string): boolean {
  return through === null || daysBetween(through, today) > FOCUS_STALE_DAYS
}

/** Days of `month` covered by data through: 0 before the month, all of it after. */
export function dataThroughDay(month: string, through: string | null): number {
  if (through === null || through < `${month}-01`) return 0
  if (through.slice(0, 7) > month) return daysInMonth(month)
  return Number(through.slice(8, 10))
}

export interface FocusPace {
  /** Where spend "should" be by data through: target × day / days in month. */
  pace_cents: number
  day: number
  days_in_month: number
  /** spent − pace: negative is under pace. */
  delta_cents: number
  /** How far over pace as a share of pace (0 when under); null when pace is 0. */
  over_ratio: number | null
  /** `waiting`: data is more than 3 days old, so pace wording is withheld. */
  state: 'under' | 'over' | 'waiting'
}

export function paceFor(input: {
  targetCents: number
  spentCents: number
  month: string
  through: string | null
  today: string
}): FocusPace {
  const { targetCents, spentCents, month, through, today } = input
  const days = daysInMonth(month)
  const day = dataThroughDay(month, through)
  const pace = Math.round((targetCents * day) / days)
  const delta = spentCents - pace
  return {
    pace_cents: pace,
    day,
    days_in_month: days,
    delta_cents: delta,
    over_ratio: pace > 0 ? Math.max(0, delta / pace) : delta > 0 ? null : 0,
    state: isStale(through, today) ? 'waiting' : delta > 0 ? 'over' : 'under',
  }
}

/** Badge for a pace: accent under, warn up to 15% over, danger beyond (or over a zero pace). */
export function paceBadge(pace: FocusPace): 'accent' | 'warn' | 'danger' | 'outline' {
  if (pace.state === 'waiting') return 'outline'
  if (pace.state === 'under') return 'accent'
  return pace.over_ratio !== null && pace.over_ratio <= 0.15 ? 'warn' : 'danger'
}

export interface LeftToSpend {
  /** target − spent; negative when over. */
  remaining_cents: number
  over_cents: number
  days_left: number
  /** remaining × 7 / days left; null when over or no days are left. */
  per_week_cents: number | null
}

/** What's left of the target, and a weekly figure for the days after data through. */
export function leftToSpend(input: {
  targetCents: number
  spentCents: number
  month: string
  through: string | null
}): LeftToSpend {
  const remaining = input.targetCents - input.spentCents
  const daysLeft = daysInMonth(input.month) - dataThroughDay(input.month, input.through)
  return {
    remaining_cents: remaining,
    over_cents: Math.max(0, -remaining),
    days_left: daysLeft,
    per_week_cents: remaining >= 0 && daysLeft > 0 ? Math.round((remaining * 7) / daysLeft) : null,
  }
}

export interface Rolling28 {
  from: string
  to: string
  spent_cents: number
  /** The baseline scaled to 28 days: baseline × 28 / 30.4. */
  normal_cents: number
  /** spent / normal − 1 (0.18 = 18% above the old normal); null when normal is 0. */
  change_ratio: number | null
  /** A closed month in the window is missing or partial. */
  incomplete: boolean
}

/** The 28 days to data through (crossing month ends) against the old normal. */
export function rolling28(input: {
  transactions: FocusTransaction[]
  categoryId: string
  through: string
  baselineCents: number
  incompleteMonths?: Set<string>
}): Rolling28 {
  const from = addDays(input.through, -27)
  const spent = categorySpend(input.transactions, input.categoryId, from, input.through)
  const normal = Math.round((input.baselineCents * 28) / DAYS_PER_MONTH)
  const months = monthsIn({ from, to: input.through })
  return {
    from,
    to: input.through,
    spent_cents: spent,
    normal_cents: normal,
    change_ratio: normal > 0 ? spent / normal - 1 : null,
    incomplete: months.some((m) => input.incompleteMonths?.has(m) ?? false),
  }
}

export interface MonthlyPoint {
  month: string
  spent_cents: number
  /** Closed, with data, and no account missing or partial. The month in progress is not. */
  complete: boolean
}

/** Category spend per month, flagging months that can't be judged. */
export function monthlySeries(input: {
  transactions: FocusTransaction[]
  categoryId: string
  from: string
  to: string
  today: string
  unreliable: Set<string>
}): MonthlyPoint[] {
  const withData = new Set(input.transactions.map((t) => t.date.slice(0, 7)))
  return monthsIn({ from: `${input.from}-01`, to: `${input.to}-01` }).map((month) => {
    const { dateFrom, dateTo } = monthDateRange(month)
    return {
      month,
      spent_cents: categorySpend(input.transactions, input.categoryId, dateFrom, dateTo),
      complete:
        month < input.today.slice(0, 7) && withData.has(month) && !input.unreliable.has(month),
    }
  })
}

export interface ThreeMonthAverage {
  average_cents: number
  /** The complete months averaged, oldest first (up to 3). */
  months: string[]
  /** average / baseline − 1; null when the baseline is 0. */
  change_ratio: number | null
}

/** Mean of the last 3 complete months before `beforeMonth`; incomplete months are skipped. */
export function threeMonthAverage(
  series: MonthlyPoint[],
  beforeMonth: string,
  baselineCents: number
): ThreeMonthAverage | null {
  const used = series.filter((p) => p.month < beforeMonth && p.complete).slice(-3)
  if (!used.length) return null
  const average = Math.round(used.reduce((s, p) => s + p.spent_cents, 0) / used.length)
  return {
    average_cents: average,
    months: used.map((p) => p.month),
    change_ratio: baselineCents > 0 ? average / baselineCents - 1 : null,
  }
}

export interface ShopClasses<T> {
  threshold_cents: number
  big: T[]
  top_ups: T[]
}

/**
 * Big shops vs top-ups for `lumpy` goals. A big shop is at least the larger of $200 and 2.5×
 * the median baseline debit ($200 alone for a manual baseline with no months). Credits are
 * not shops and are left out of both lists.
 */
export function classifyShops<T extends Debit>(
  debits: T[],
  baselineDebits: Debit[]
): ShopClasses<T> {
  const size = (t: Debit) => -t.amount_cents
  const purchases = debits.filter((t) => t.amount_cents < 0)
  const reference = median(baselineDebits.filter((t) => t.amount_cents < 0).map(size)) ?? 0
  const threshold = Math.max(BIG_SHOP_MIN_CENTS, Math.round(BIG_SHOP_MEDIAN_MULTIPLE * reference))
  return {
    threshold_cents: threshold,
    big: purchases.filter((t) => size(t) >= threshold),
    top_ups: purchases.filter((t) => size(t) < threshold),
  }
}

export interface WeekToDate {
  from: string
  to: string
  spent_cents: number
  /** target × days / days in month: 7 days for a full week, fewer for a short first week. */
  guide_cents: number
  /** Monday-to-Sunday days the guide covers (7, or fewer when the goal started mid-week). */
  guide_days: number
}

/**
 * Monday (or the goal's start, if later and data reaches it) to data through. The guide uses the given month's
 * target and length, even when the week began in the previous month.
 */
export function weekToDate(input: {
  transactions: FocusTransaction[]
  categoryId: string
  through: string
  month: string
  targetCents: number
  startedOn?: string
}): WeekToDate {
  const monday = mondayOf(input.through)
  // A goal that started mid-week has a short first week, once data reaches its start.
  const start = input.startedOn
  const from = start && start > monday && start <= input.through ? start : monday
  const guideDays = daysBetween(from, addDays(monday, 6)) + 1
  return {
    from,
    to: input.through,
    spent_cents: categorySpend(input.transactions, input.categoryId, from, input.through),
    guide_cents: Math.round((input.targetCents * guideDays) / daysInMonth(input.month)),
    guide_days: guideDays,
  }
}

export interface PurchaseStats {
  count: number
  average_cents: number | null
  /** Purchases per 7 days over the baseline months; null without baseline months. */
  baseline_weekly_count: number | null
  baseline_average_cents: number | null
}

/** Purchases in a window vs the baseline months' weekly rate and average size. */
export function purchaseStats(input: {
  transactions: FocusTransaction[]
  categoryId: string
  from: string
  to: string
  baselineMonths: string[]
}): PurchaseStats {
  const { transactions, categoryId, from, to, baselineMonths } = input
  const debits = categoryDebits(transactions, categoryId, from, to)
  const base = baselineMonths.flatMap((m) => {
    const { dateFrom, dateTo } = monthDateRange(m)
    return categoryDebits(transactions, categoryId, dateFrom, dateTo)
  })
  const baseDays = baselineMonths.reduce((s, m) => s + daysInMonth(m), 0)
  const mean = (rows: Debit[]) =>
    rows.length ? Math.round(rows.reduce((s, t) => s - t.amount_cents, 0) / rows.length) : null
  return {
    count: debits.length,
    average_cents: mean(debits),
    baseline_weekly_count: baseDays ? Math.round((base.length * 70) / baseDays) / 10 : null,
    baseline_average_cents: mean(base),
  }
}

type GoalRow = Pick<
  FocusGoal,
  'category_id' | 'started_on' | 'ended_on' | 'created_at' | 'baseline_cents' | 'target_cents'
>

export interface SavedVsBaseline {
  /** Σ (baseline − actual) over complete months a goal judged; negative = above old normal. */
  total_cents: number
  /** `category_id:month` pairs counted. */
  counted: { category_id: string; month: string; saved_cents: number }[]
  /** Closed months a goal judged that were left out as incomplete. */
  skipped: { category_id: string; month: string }[]
  /** 1st of the month after the earliest started month, while nothing has been counted. */
  first_result_on: string | null
}

/**
 * Saved against the old normal: every complete, closed month since each goal started (the
 * start month counts in full), judged by the goal row active in it. Goals that haven't
 * started yet, and the month in progress, are not counted.
 */
export function savedVsBaseline(input: {
  goals: GoalRow[]
  seriesByCategory: Map<string, MonthlyPoint[]>
  today: string
}): SavedVsBaseline {
  const { goals, seriesByCategory, today } = input
  const current = today.slice(0, 7)
  const started = goals.filter((g) => g.started_on <= today && g.started_on !== g.ended_on)
  const counted: SavedVsBaseline['counted'] = []
  const skipped: SavedVsBaseline['skipped'] = []
  for (const [categoryId, series] of seriesByCategory) {
    for (const point of series) {
      if (point.month >= current) continue
      const row = goalsForMonth(
        started.filter((g) => g.category_id === categoryId),
        point.month
      )[0]
      if (!row) continue
      if (!point.complete) skipped.push({ category_id: categoryId, month: point.month })
      else
        counted.push({
          category_id: categoryId,
          month: point.month,
          saved_cents: row.baseline_cents - point.spent_cents,
        })
    }
  }
  const firstStart = started.map((g) => g.started_on.slice(0, 7)).sort()[0]
  return {
    total_cents: counted.reduce((s, c) => s + c.saved_cents, 0),
    counted,
    skipped,
    first_result_on:
      counted.length === 0 && firstStart !== undefined ? `${nextMonth(firstStart)}-01` : null,
  }
}

/**
 * This month's estimated saving: spend so far plus the last 28 days' daily rate for the days
 * left, against the baseline. An estimate only; never part of the saved total.
 */
export function monthSavingEstimate(input: {
  baselineCents: number
  spentCents: number
  rolling: Pick<Rolling28, 'spent_cents'>
  daysLeft: number
}): number {
  const projected = input.spentCents + Math.round((input.rolling.spent_cents * input.daysLeft) / 28)
  return input.baselineCents - projected
}

export interface StepDown {
  suggested_cents: number
  months: [string, string]
}

/**
 * When the last 2 closed months were both complete and under the target that judged each,
 * suggest the higher of the two rounded up to $50, if that's below the current target.
 * Never on incomplete data: an incomplete month in either slot means no suggestion.
 */
export function stepDownSuggestion(input: {
  series: MonthlyPoint[]
  /** Target that judged each month (from the goal row active then). */
  targetFor: (month: string) => number | null
  currentTargetCents: number
  currentMonth: string
}): StepDown | null {
  const last = prevMonth(input.currentMonth)
  const before = prevMonth(last)
  const points = [before, last].map((m) => input.series.find((p) => p.month === m))
  for (const [i, p] of points.entries()) {
    const target = input.targetFor([before, last][i]!)
    if (!p || !p.complete || target === null || p.spent_cents >= target) return null
  }
  const higher = Math.max(points[0]!.spent_cents, points[1]!.spent_cents, 0)
  const suggested = Math.ceil(higher / STEP_DOWN_ROUND_CENTS) * STEP_DOWN_ROUND_CENTS
  if (suggested <= 0 || suggested >= input.currentTargetCents) return null
  return { suggested_cents: suggested, months: [before, last] }
}

/** Big shops grouped by day, for the "big shop on 30 Nov" note. */
export function bigShopDays(big: Pick<FinancialTransaction, 'date' | 'amount_cents'>[]) {
  const byDay = new Map<string, number>()
  for (const t of big) byDay.set(t.date, (byDay.get(t.date) ?? 0) - t.amount_cents)
  return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, cents]) => ({ date, cents }))
}
