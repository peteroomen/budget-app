import { Badge } from '@/components/ui/badge'
import { paceBadge, type FocusPace } from '@/lib/finance/focus-calc'
import { cn } from '@/lib/utils'
import { formatWholeNZD } from './format'

const FILL: Record<ReturnType<typeof paceBadge>, string> = {
  accent: 'bg-primary',
  warn: 'bg-warning',
  danger: 'bg-destructive',
  outline: 'bg-muted-foreground/50',
}

interface FocusMonthBarProps {
  spentCents: number
  targetCents: number
  pace: FocusPace
}

/** Spent vs target, with a tick where spend would be on pace at data through. */
export function FocusMonthBar({ spentCents, targetCents, pace }: FocusMonthBarProps) {
  const variant = paceBadge(pace)
  const fill = targetCents > 0 ? Math.min(100, Math.max(0, (spentCents / targetCents) * 100)) : 100
  const tick = targetCents > 0 ? Math.min(100, (pace.pace_cents / targetCents) * 100) : 0
  const amount = formatWholeNZD(Math.abs(pace.delta_cents))
  return (
    <div className="space-y-1.5">
      <div
        className="relative h-2 rounded-full bg-muted"
        role="img"
        aria-label={`${formatWholeNZD(spentCents)} of ${formatWholeNZD(targetCents)} spent; on pace would be ${formatWholeNZD(pace.pace_cents)}`}
      >
        <div className={cn('h-full rounded-full', FILL[variant])} style={{ width: `${fill}%` }} />
        {pace.state !== 'waiting' && (
          <div
            className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground/70"
            style={{ left: `calc(${tick}% - 1px)` }}
            aria-hidden
          />
        )}
      </div>
      <div className="flex items-center gap-2 text-sm">
        {pace.state === 'waiting' ? (
          <span className="text-muted-foreground">Waiting for recent transactions</span>
        ) : (
          <>
            <Badge variant={variant}>
              {pace.state === 'under'
                ? 'On track'
                : pace.over_ratio === null
                  ? 'Over'
                  : `${Math.max(1, Math.round(pace.over_ratio * 100))}% over`}
            </Badge>
            <span>
              {pace.state === 'over' ? 'Over' : 'Under'} pace by{' '}
              <span className="font-mono tabular-nums">{amount}</span>
            </span>
          </>
        )}
      </div>
    </div>
  )
}
