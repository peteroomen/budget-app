import { nextMonth } from '@/lib/utils/month'

/** An inclusive range of ISO dates. */
export interface Period {
  from: string
  to: string
}

/** YYYY-MM months touching the period, oldest first. */
export function monthsIn(period: Period): string[] {
  const months: string[] = []
  for (let m = period.from.slice(0, 7); m <= period.to.slice(0, 7); m = nextMonth(m)) months.push(m)
  return months
}

/** Median of integer values, rounded to a whole number; null when there are none. */
export function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

/** The `YYYY-MM` month `count` months after (negative: before) the given one. */
export function addMonths(month: string, count: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}
