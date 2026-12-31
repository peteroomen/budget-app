import { isValidDate } from '@/lib/import/validation'
import { addDays } from '@/lib/bank/akahu'
import { isValidMonth, monthDateRange, nzDate } from '@/lib/utils/month'
import { median, monthsIn, type Period } from '@/lib/finance/months'

export class ToolError extends Error {
  constructor(
    public code:
      | 'invalid_input'
      | 'invalid_range'
      | 'no_household'
      | 'unavailable'
      | 'not_found'
      | 'not_allowed',
    message: string,
    public extra?: Record<string, unknown>
  ) {
    super(message)
  }
}

const nzd = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' })
/** Display string for cents; *_cents integers stay the source of truth. */
export function money(cents: number): string {
  return nzd.format(cents / 100)
}

export type { Period } from '@/lib/finance/months'

/** Calendar days between two ISO dates, inclusive. */
export function daysInclusive(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1
  )
}

/** A `month` or a `from`/`to` pair, capped (financial_snapshot allows at most 1461 days). */
export function resolvePeriod(
  input: { month?: string | undefined; from?: string | undefined; to?: string | undefined },
  maxDays: number,
  fallback?: Period
): Period {
  if (input.month !== undefined) {
    if (!isValidMonth(input.month)) throw new ToolError('invalid_input', 'month must be YYYY-MM')
    const { dateFrom, dateTo } = monthDateRange(input.month)
    return { from: dateFrom, to: dateTo }
  }
  const from = input.from ?? fallback?.from
  const to = input.to ?? fallback?.to ?? nzDate()
  if (!from) throw new ToolError('invalid_input', 'Give month, or from and to (YYYY-MM-DD)')
  if (!isValidDate(from) || !isValidDate(to))
    throw new ToolError('invalid_input', 'Dates must be YYYY-MM-DD')
  if (to < from) throw new ToolError('invalid_range', 'to is before from')
  if (daysInclusive(from, to) > maxDays)
    throw new ToolError('invalid_range', `The range can be at most ${maxDays} days`)
  return { from, to }
}

export function monthsBack(month: string, count: number): string {
  let m = month
  for (let i = 0; i < count; i++) {
    const [y, mm] = [Number(m.slice(0, 4)), Number(m.slice(5, 7))]
    m = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`
  }
  return m
}

export function defaultPeriod(months: number, today = nzDate()): Period {
  return { from: `${monthsBack(today.slice(0, 7), months - 1)}-01`, to: today }
}

export { addDays, median, monthsIn }
