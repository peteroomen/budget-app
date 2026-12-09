import { Badge } from '@/components/ui/badge'
import type { FocusPastRowView } from '@/lib/queries/focus-dashboard'
import { formatWholeNZD } from './format'

/** A past month's result vs its target: "$2,310 of $2,400 · on target". */
export function FocusPastMonthRow({ row }: { row: FocusPastRowView }) {
  const target = row.goal.target_cents
  const over = row.spent_cents - target
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
      <span className="font-medium">{row.category.name}</span>
      <span className="flex items-center gap-2">
        <span>
          <span className="font-mono tabular-nums">{formatWholeNZD(row.spent_cents)}</span>
          <span className="text-muted-foreground"> of </span>
          <span className="font-mono tabular-nums">{formatWholeNZD(target)}</span>
        </span>
        {!row.complete ? (
          <Badge variant="outline">Incomplete</Badge>
        ) : over > 0 ? (
          <Badge variant={over / target > 0.15 ? 'danger' : 'warn'}>
            Over by {formatWholeNZD(over)}
          </Badge>
        ) : (
          <Badge variant="accent">On target</Badge>
        )}
      </span>
    </div>
  )
}
