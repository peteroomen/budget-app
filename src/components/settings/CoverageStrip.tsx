import type { AccountMonths } from '@/lib/finance/month-coverage'
import { cn } from '@/lib/utils'

const label = new Intl.DateTimeFormat('en-NZ', { month: 'short', timeZone: 'UTC' })

/** One cell per month: transaction count, red when missing, amber when partial. */
export function CoverageStrip({ months }: { months: AccountMonths }) {
  const partial = new Set(months.partialMonths.map((p) => p.month))
  const gaps = new Set(months.gapMonths)
  return (
    <ol
      className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(13,minmax(0,1fr))]"
      aria-label="Transactions per month"
    >
      {[...months.counts].map(([month, count]) => {
        const state = gaps.has(month) ? 'missing' : partial.has(month) ? 'partial' : 'ok'
        return (
          <li
            key={month}
            title={`${month}: ${count} transactions${state === 'ok' ? '' : ` (${state})`}`}
            className={cn(
              'rounded border px-1 py-0.5 text-center text-[10px] leading-tight',
              state === 'missing' && 'border-destructive/50 bg-destructive/10',
              state === 'partial' && 'border-warning/50 bg-warning/10'
            )}
          >
            <span className="block text-muted-foreground">
              {label.format(new Date(`${month}-01T00:00:00Z`))}
            </span>
            <span className="font-mono tabular-nums">{count}</span>
          </li>
        )
      })}
    </ol>
  )
}
