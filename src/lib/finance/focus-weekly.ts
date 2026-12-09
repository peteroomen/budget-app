import { addDays } from '@/lib/bank/akahu'
import {
  categoryDebits,
  categorySpend,
  classifyShops,
  daysBetween,
  daysInMonth,
  isStale,
  mondayOf,
  type FocusTransaction,
} from '@/lib/finance/focus-calc'
import { goalOnDate, goalsForMonth } from '@/lib/finance/focus-goals'
import { HOUSEHOLD_TIMEZONE, monthDateRange } from '@/lib/utils/month'
import type { Category, FocusGoal } from '@/types'

/*
 * The weekly focus recap, shared by the Sunday `focus_weekly` push and the Monday weekly
 * email so both show the same numbers. Pure: integer cents, Pacific/Auckland dates.
 */

/** Sunday from this NZ hour (inclusive) to midnight is the `focus_weekly` send window. */
export const FOCUS_WEEKLY_FROM_HOUR = 16

const wholeNzd = new Intl.NumberFormat('en-NZ', {
  style: 'currency',
  currency: 'NZD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})
const dayFormat = new Intl.DateTimeFormat('en-NZ', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/** "$1,240" (whole dollars; cents stay the source of truth). */
export function wholeDollars(cents: number): string {
  return wholeNzd.format(cents / 100)
}

/** "8 Dec" for a `YYYY-MM-DD` date. */
export function dayLabel(date: string): string {
  return dayFormat.format(new Date(`${date}T00:00:00Z`))
}

/** ISO 8601 week key of a `YYYY-MM-DD` date, e.g. 2026-W50. */
export function isoWeekOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((d.getTime() - yearStart) / 86400000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

/** True on Sunday from 4pm to midnight in Pacific/Auckland, whatever the DST offset. */
export function isFocusWeeklyTime(now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: HOUSEHOLD_TIMEZONE,
    weekday: 'long',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(now)
  const weekday = parts.find((p) => p.type === 'weekday')?.value
  const hour = Number(parts.find((p) => p.type === 'hour')?.value)
  return weekday === 'Sunday' && hour >= FOCUS_WEEKLY_FROM_HOUR
}

/** The Sunday that ends the week being recapped: today on a Sunday, else the last one. */
export function recapSunday(today: string): string {
  return new Date(`${today}T00:00:00Z`).getUTCDay() === 0 ? today : addDays(mondayOf(today), -1)
}

export interface FocusWeeklyRow {
  category_id: string
  name: string
  style: FocusGoal['style']
  /** Monday (or the goal's start, if later) to Sunday. */
  from: string
  to: string
  spent_cents: number
  /** target × days / days in the month the week ends in. */
  guide_cents: number
  purchases: number
  /** `lumpy` goals only. */
  top_ups: number | null
  big_shops: number | null
  /** Next week's guide: what's left of that month's target × 7 / days left. Null when over. */
  next_guide_cents: number | null
  /** How far over that month's target spend already is (0 when not over). */
  next_over_cents: number
}

export interface FocusWeekly {
  /** ISO week of the recapped week: the dedupe key for `focus_weekly`. */
  week_key: string
  from: string
  to: string
  through: string | null
  /** Data stops before the recapped Sunday, or is more than 3 days old. */
  partial: boolean
  rows: FocusWeeklyRow[]
}

/** Last week's spend per focus category against the guide, and next week's guide. */
export function focusWeeklySummary(input: {
  goals: FocusGoal[]
  categories: Pick<Category, 'id' | 'name'>[]
  transactions: FocusTransaction[]
  through: string | null
  today: string
}): FocusWeekly | null {
  const { goals, categories, transactions: tx, through, today } = input
  const sunday = recapSunday(today)
  const monday = addDays(sunday, -6)
  const month = sunday.slice(0, 7)
  const nextMonday = addDays(sunday, 1)
  const nextMonthKey = nextMonday.slice(0, 7)
  const countedTo = through !== null && through < sunday ? through : sunday
  const rows: FocusWeeklyRow[] = []

  for (const goal of goalsForMonth(goals, month)) {
    if (goal.started_on > sunday || (goal.ended_on !== null && goal.ended_on <= monday)) continue
    const cat = goal.category_id
    const from = goal.started_on > monday ? goal.started_on : monday
    const guideDays = daysBetween(from, sunday) + 1
    const debits = countedTo >= from ? categoryDebits(tx, cat, from, countedTo) : []
    const baseDebits = goal.baseline_months.flatMap((m) => {
      const r = monthDateRange(m)
      return categoryDebits(tx, cat, r.dateFrom, r.dateTo)
    })
    const shops = goal.style === 'lumpy' ? classifyShops(debits, baseDebits) : null

    const next = goalOnDate(goals, cat, nextMonday)
    let nextGuide: number | null = null
    let nextOver = 0
    if (next) {
      const range = monthDateRange(nextMonthKey)
      const spentNext =
        nextMonday > range.dateFrom ? categorySpend(tx, cat, range.dateFrom, sunday) : 0
      const remaining = next.target_cents - spentNext
      const daysLeft = daysInMonth(nextMonthKey) - Number(nextMonday.slice(8, 10)) + 1
      if (remaining >= 0) nextGuide = Math.round((remaining * 7) / daysLeft)
      else nextOver = -remaining
    }

    rows.push({
      category_id: cat,
      name: categories.find((c) => c.id === cat)?.name ?? 'Category',
      style: goal.style,
      from,
      to: sunday,
      spent_cents: countedTo >= from ? categorySpend(tx, cat, from, countedTo) : 0,
      guide_cents: Math.round((goal.target_cents * guideDays) / daysInMonth(month)),
      purchases: debits.length,
      top_ups: shops ? shops.top_ups.length : null,
      big_shops: shops ? shops.big.length : null,
      next_guide_cents: next ? nextGuide : null,
      next_over_cents: nextOver,
    })
  }
  if (!rows.length) return null
  rows.sort((a, b) => a.name.localeCompare(b.name))
  return {
    week_key: isoWeekOf(sunday),
    from: monday,
    to: sunday,
    through,
    partial: through === null || through < sunday || isStale(through, today),
    rows,
  }
}

function countLabel(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** One plain-text line per category, e.g. "Groceries: $540 of $587, 3 top-ups. This week: $480." */
export function focusWeeklyLines(summary: FocusWeekly): string[] {
  const lines = summary.rows.map((r) => {
    const counts =
      r.top_ups !== null
        ? r.big_shops
          ? `${countLabel(r.big_shops, 'big shop', 'big shops')}, ${countLabel(r.top_ups, 'top-up', 'top-ups')}`
          : countLabel(r.top_ups, 'top-up', 'top-ups')
        : countLabel(r.purchases, 'purchase', 'purchases')
    const next =
      r.next_guide_cents !== null
        ? ` This week: ${wholeDollars(r.next_guide_cents)}.`
        : r.next_over_cents > 0
          ? ` Already ${wholeDollars(r.next_over_cents)} over this month's target.`
          : ''
    return `${r.name}: ${wholeDollars(r.spent_cents)} of ${wholeDollars(r.guide_cents)}, ${counts}.${next}`
  })
  if (summary.partial)
    lines.push(
      summary.through === null
        ? 'No recent transactions yet.'
        : `Data to ${dayLabel(summary.through)}, so last week may be incomplete.`
    )
  return lines
}
