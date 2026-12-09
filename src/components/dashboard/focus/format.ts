import { formatDay, formatWholeNZD } from '@/components/budgets/focus/money'

export { formatDay, formatWholeNZD }

const monthShort = new Intl.DateTimeFormat('en-NZ', { month: 'short', timeZone: 'UTC' })
const monthLong = new Intl.DateTimeFormat('en-NZ', { month: 'long', timeZone: 'UTC' })

/** "Nov" for a `YYYY-MM` month. */
export function shortMonth(month: string): string {
  return monthShort.format(new Date(`${month}-01T00:00:00Z`))
}

/** "1 January" for a `YYYY-MM-DD` date. */
export function longDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  return `${d.getUTCDate()} ${monthLong.format(d)}`
}

/** "18% above old normal" / "9% below old normal" / "same as old normal". */
export function versusNormal(ratio: number | null): string {
  if (ratio === null) return 'no old normal to compare'
  const pct = Math.round(Math.abs(ratio) * 100)
  if (pct === 0) return 'same as old normal'
  return `${pct}% ${ratio > 0 ? 'above' : 'below'} old normal`
}
