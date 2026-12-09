import { addDays } from '@/lib/bank/akahu'
import { expenseCents } from '@/lib/finance/amounts'
import {
  categoryDebits,
  categorySpend,
  classifyShops,
  daysBetween,
  daysInMonth,
  mondayOf,
  type FocusTransaction,
} from '@/lib/finance/focus-calc'
import { brandOf } from '@/lib/finance/merchant-brand'
import { monthsIn } from '@/lib/finance/months'
import { merchantKey } from '@/lib/finance/one-offs'
import type { FinancialTransaction } from '@/lib/queries/financial-snapshot'
import { monthDateRange } from '@/lib/utils/month'

/*
 * Focus detail sheet maths: rolling averages, Mon–Sun weekly buckets, brand breakdown and
 * habit rates. Pure: no I/O, integer cents, Pacific/Auckland `YYYY-MM-DD` dates. Spend uses
 * `expenseCents` (refunds reduce it, transfers are excluded); counts use debits only.
 */

/** Months of history the trend chart shows, current month included. */
export const DETAIL_MONTHS = 18
/** Mon–Sun weeks the weekly line shows, the week in progress included. */
export const DETAIL_WEEKS = 16
/** Complete weeks the "now" habit rates cover. */
export const HABIT_WEEKS = 4
/** Brands shown by name; the rest fold into "Other". */
export const BRAND_LIMIT = 6

type Debit = Pick<FinancialTransaction, 'amount_cents'>
export type DetailTransaction = FocusTransaction &
  Pick<FinancialTransaction, 'merchant_name' | 'description' | 'is_recurring'>

/**
 * Trailing mean over `window` slots ending at each index. A null value is a slot that can't
 * be judged: it gets no mean itself, and a window needs at least `minPoints` known values.
 */
export function rollingMean(
  values: (number | null)[],
  window: number,
  minPoints = window
): (number | null)[] {
  return values.map((value, i) => {
    if (value === null) return null
    const known = values
      .slice(Math.max(0, i - window + 1), i + 1)
      .filter((v): v is number => v !== null)
    if (known.length < minPoints) return null
    return Math.round(known.reduce((s, v) => s + v, 0) / known.length)
  })
}

export interface WeekBucket {
  /** Monday. */
  from: string
  /** Sunday. */
  to: string
  spent_cents: number
  /** The week runs past data through (the week in progress). */
  partial: boolean
  /** Touches a closed month with missing or partial data. */
  incomplete: boolean
  /** target × 7 / days in month, from the goal row active then; null before the goal. */
  guide_cents: number | null
  /** Mean of the last 4 judged weeks (at least 3 known); null for a partial week. */
  average_cents: number | null
}

/**
 * The last `weeks` Mon–Sun weeks to data through. The guide for a week uses the target and
 * month length on its Sunday (or on data through, for the week in progress), so the current
 * week matches the dashboard card.
 */
export function weeklyBuckets(input: {
  transactions: FocusTransaction[]
  categoryId: string
  through: string
  weeks: number
  targetOn: (date: string) => number | null
  unreliable?: Set<string>
}): WeekBucket[] {
  const lastMonday = mondayOf(input.through)
  const buckets = Array.from({ length: input.weeks }, (_, i) => {
    const from = addDays(lastMonday, -7 * (input.weeks - 1 - i))
    const to = addDays(from, 6)
    const guideDate = to < input.through ? to : input.through
    const target = input.targetOn(guideDate)
    const months = monthsIn({ from, to: guideDate })
    return {
      from,
      to,
      spent_cents: categorySpend(input.transactions, input.categoryId, from, to),
      partial: to > input.through,
      incomplete: months.some((m) => input.unreliable?.has(m) ?? false),
      guide_cents:
        target === null ? null : Math.round((target * 7) / daysInMonth(guideDate.slice(0, 7))),
    }
  })
  const averages = rollingMean(
    buckets.map((b) => (b.partial || b.incomplete ? null : b.spent_cents)),
    4,
    3
  )
  return buckets.map((b, i) => ({ ...b, average_cents: averages[i] ?? null }))
}

export interface BrandRow {
  brand: string
  /** Spend in the period (refunds reduce it). */
  spent_cents: number
  trips: number
  /** Mean purchase size; null with no purchases. */
  average_cents: number | null
  /** Baseline months: monthly average spend, trips a month and mean purchase size. */
  baseline_spent_cents: number | null
  baseline_trips: number | null
  baseline_average_cents: number | null
  /** Brands folded into this row ("Other" only). */
  folded: number
}

interface BrandTotals {
  spent: number
  trips: number
  tripCents: number
}

function brandTotals(rows: DetailTransaction[]): Map<string, BrandTotals> {
  const out = new Map<string, BrandTotals>()
  for (const t of rows) {
    const brand = brandOf(merchantKey(t))
    const cur = out.get(brand) ?? { spent: 0, trips: 0, tripCents: 0 }
    cur.spent += expenseCents(t.amount_cents, t.category?.type)
    if (t.amount_cents < 0 && expenseCents(t.amount_cents, t.category?.type) > 0) {
      cur.trips += 1
      cur.tripCents -= t.amount_cents
    }
    out.set(brand, cur)
  }
  return out
}

const inRange = (t: { date: string }, from: string, to: string) => t.date >= from && t.date <= to

/**
 * Spend and trips per brand (`brandOf`) in a period against the baseline months' monthly
 * average. Brands are ordered by the larger of now and before; past `limit` they fold into
 * one "Other" row.
 */
export function brandBreakdown(input: {
  transactions: DetailTransaction[]
  categoryId: string
  from: string
  to: string
  baselineMonths: string[]
  limit?: number
}): BrandRow[] {
  const inCategory = input.transactions.filter((t) => t.category_id === input.categoryId)
  const now = brandTotals(inCategory.filter((t) => inRange(t, input.from, input.to)))
  const baseRows = input.baselineMonths.flatMap((m) => {
    const r = monthDateRange(m)
    return inCategory.filter((t) => inRange(t, r.dateFrom, r.dateTo))
  })
  const before = brandTotals(baseRows)
  const n = input.baselineMonths.length
  const row = (brand: string, a?: BrandTotals, b?: BrandTotals, folded = 0): BrandRow => ({
    brand,
    spent_cents: a?.spent ?? 0,
    trips: a?.trips ?? 0,
    average_cents: a && a.trips ? Math.round(a.tripCents / a.trips) : null,
    baseline_spent_cents: n ? Math.round((b?.spent ?? 0) / n) : null,
    baseline_trips: n ? Math.round(((b?.trips ?? 0) * 10) / n) / 10 : null,
    baseline_average_cents: b && b.trips ? Math.round(b.tripCents / b.trips) : null,
    folded,
  })
  const rows = [...new Set([...now.keys(), ...before.keys()])]
    .map((brand) => row(brand, now.get(brand), before.get(brand)))
    .filter((r) => r.trips > 0 || r.spent_cents !== 0 || (r.baseline_trips ?? 0) > 0)
    .sort(
      (x, y) =>
        Math.max(y.spent_cents, y.baseline_spent_cents ?? 0) -
          Math.max(x.spent_cents, x.baseline_spent_cents ?? 0) || x.brand.localeCompare(y.brand)
    )
  const limit = input.limit ?? BRAND_LIMIT
  if (rows.length <= limit + 1) return rows
  const rest = rows.slice(limit).map((r) => r.brand)
  const sum = (map: Map<string, BrandTotals>) =>
    rest.reduce(
      (acc, brand) => {
        const t = map.get(brand)
        return t
          ? {
              spent: acc.spent + t.spent,
              trips: acc.trips + t.trips,
              tripCents: acc.tripCents + t.tripCents,
            }
          : acc
      },
      { spent: 0, trips: 0, tripCents: 0 }
    )
  return [...rows.slice(0, limit), row('Other', sum(now), sum(before), rest.length)]
}

export interface HabitRate {
  /** Purchases per 7 days, to one decimal place. */
  per_week: number | null
  average_cents: number | null
}

export interface HabitLine {
  kind: 'purchases' | 'top_ups' | 'big_shops'
  now: HabitRate
  before: HabitRate
}

export interface HabitStats {
  /** The last 4 complete Mon–Sun weeks to data through. */
  from: string
  to: string
  /** `lumpy` goals: the big-shop threshold; null otherwise. */
  threshold_cents: number | null
  lines: HabitLine[]
  /** The window touches a closed month with missing or partial data. */
  incomplete: boolean
  /** No baseline months (a manual baseline): there is nothing to compare with. */
  no_baseline: boolean
}

/** The last `weeks` complete Mon–Sun weeks: ending on data through if it is a Sunday. */
export function completeWeeks(through: string, weeks: number): { from: string; to: string } {
  const monday = mondayOf(through)
  const to = daysBetween(monday, through) === 6 ? through : addDays(monday, -1)
  return { from: addDays(to, -(7 * weeks - 1)), to }
}

function rate(debits: Debit[], days: number): HabitRate {
  const cents = debits.reduce((s, t) => s - t.amount_cents, 0)
  return {
    per_week: days > 0 ? Math.round((debits.length * 70) / days) / 10 : null,
    average_cents: debits.length ? Math.round(cents / debits.length) : null,
  }
}

/**
 * Purchases per week and the average purchase, now (the last 4 complete weeks) vs the
 * baseline months. `lumpy` goals split into top-ups and big shops (`classifyShops` against
 * the baseline debits); other goals get one "purchases" line.
 */
export function habitStats(input: {
  transactions: FocusTransaction[]
  categoryId: string
  through: string
  baselineMonths: string[]
  lumpy: boolean
  unreliable?: Set<string>
}): HabitStats {
  const { transactions, categoryId, through, baselineMonths, lumpy } = input
  const window = completeWeeks(through, HABIT_WEEKS)
  const nowDays = HABIT_WEEKS * 7
  const recent = categoryDebits(transactions, categoryId, window.from, window.to)
  const base = baselineMonths.flatMap((m) => {
    const r = monthDateRange(m)
    return categoryDebits(transactions, categoryId, r.dateFrom, r.dateTo)
  })
  const baseDays = baselineMonths.reduce((s, m) => s + daysInMonth(m), 0)
  const line = (kind: HabitLine['kind'], a: Debit[], b: Debit[]): HabitLine => ({
    kind,
    now: rate(a, nowDays),
    before: baseDays ? rate(b, baseDays) : { per_week: null, average_cents: null },
  })
  let lines: HabitLine[]
  let threshold: number | null = null
  if (lumpy) {
    const nowShops = classifyShops(recent, base)
    const baseShops = classifyShops(base, base)
    threshold = nowShops.threshold_cents
    lines = [
      line('top_ups', nowShops.top_ups, baseShops.top_ups),
      line('big_shops', nowShops.big, baseShops.big),
    ]
  } else lines = [line('purchases', recent, base)]
  return {
    ...window,
    threshold_cents: threshold,
    lines,
    incomplete: monthsIn(window).some((m) => input.unreliable?.has(m) ?? false),
    no_baseline: baseDays === 0,
  }
}
