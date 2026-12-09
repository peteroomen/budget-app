import { Badge } from '@/components/ui/badge'
import { isStale } from '@/lib/finance/balances'
import { explainSpan } from '@/lib/finance/balance-explain'
import type { AccountBalanceOverview } from '@/lib/queries/balances'
import { formatCents, formatNzDay, formatNzTime } from './balance-format'

/** Latest balance, its provenance and the balance checks that need a look or are waiting. */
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
  const waiting = overview?.spans.filter((s) => s.status === 'waiting') ?? []
  const newest = gaps[gaps.length - 1] ?? waiting[waiting.length - 1]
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
            {gaps.length === 1
              ? '1 balance check needs a look'
              : `${gaps.length} balance checks need a look`}
          </Badge>
        )}
        {gaps.length === 0 && waiting.length > 0 && (
          <Badge variant="outline">Waiting for bank transactions</Badge>
        )}
      </div>
      {newest && (
        <p className="text-xs text-muted-foreground">
          {explainSpan(newest).summary} Open History for details.
        </p>
      )}
    </div>
  )
}
