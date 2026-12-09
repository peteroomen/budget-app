import { parseMoney } from '@/lib/import/validation'

const wholeNzd = new Intl.NumberFormat('en-NZ', {
  style: 'currency',
  currency: 'NZD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

/** Whole-dollar display for focus amounts (cents stay the source of truth). */
export function formatWholeNZD(cents: number): string {
  return wholeNzd.format(cents / 100)
}

/** Cents as an editable dollar string: 319022 → "3190.22", 260000 → "2600". */
export function centsToInput(cents: number | null): string {
  if (cents === null) return ''
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)
}

/** A positive dollar amount typed by the user, in integer cents; null if invalid. */
export function inputToCents(value: string): number | null {
  const cents = parseMoney(value.replace(/^\$/, ''))
  return cents !== null && cents > 0 ? cents : null
}

const monthName = new Intl.DateTimeFormat('en-NZ', { month: 'short', timeZone: 'UTC' })

/** "May, Jun, Jul, Aug, Sep, Nov 2026"; each month gets its year when the list spans two. */
export function describeMonths(months: string[]): string {
  if (!months.length) return 'Entered manually'
  const name = (m: string) => monthName.format(new Date(`${m}-01T00:00:00Z`))
  const years = new Set(months.map((m) => m.slice(0, 4)))
  if (years.size > 1) return months.map((m) => `${name(m)} ${m.slice(0, 4)}`).join(', ')
  return `${months.map(name).join(', ')} ${months[0]!.slice(0, 4)}`
}

const dayFormat = new Intl.DateTimeFormat('en-NZ', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

/** "9 Dec" for a YYYY-MM-DD date. */
export function formatDay(date: string): string {
  return dayFormat.format(new Date(`${date}T00:00:00Z`))
}
