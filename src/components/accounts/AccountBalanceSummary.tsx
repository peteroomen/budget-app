import { Badge } from '@/components/ui/badge'
import { isStale } from '@/lib/finance/balances'
import type { AccountBalanceOverview } from '@/lib/queries/balances'
import { formatCents, formatNzDay, formatNzTime } from './balance-format'

/** Latest balance, its provenance and any unexplained reconciliation gap. */
export function AccountBalanceSummary({
  overview,
  now,
}: {
  overview: AccountBalanceOverview | undefined
  now: number
}) {
  const latest = overview?.latest ?? null
  if (!latest) return <p className="text-sm text-muted-foreground">No balance recorded yet.</p>
  const gaps = overview?.spans.filter((s) => s.status === 'gap') ?? []
  const provenance =
    latest.source === 'akahu'
      ? `as of ${formatNzTime(latest.as_of)} · from bank feed`
      : `end of ${formatNzDay(latest.as_of_date)} · entered manually`
  return (
    <div className="space-y-1">
      <p className="font-mono text-xl tabular-nums">{formatCents(latest.balance_cents)}</p>
      <p className="text-xs text-muted-foreground">{provenance}</p>
      {latest.available_cents !== null && latest.available_cents !== latest.balance_cents && (
        <p className="text-xs text-muted-foreground">
          Available <span className="font-mono">{formatCents(latest.available_cents)}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {isStale(latest, now) && <Badge variant="warn">Balance over 36 hours old</Badge>}
        {gaps.length > 0 && (
          <Badge variant="danger">
            {gaps.length === 1 ? '1 unexplained gap' : `${gaps.length} unexplained gaps`}
          </Badge>
        )}
      </div>
    </div>
  )
}
