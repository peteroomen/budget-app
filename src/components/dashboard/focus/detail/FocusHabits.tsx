import { ArrowRight } from 'lucide-react'
import { describeMonths } from '@/components/budgets/focus/money'
import type { HabitLine, HabitStats } from '@/lib/finance/focus-detail'
import { formatDay, formatWholeNZD } from '../format'
import { perWeek } from './detail-format'

const NAMES: Record<HabitLine['kind'], string> = {
  purchases: 'Purchases',
  top_ups: 'Top-ups',
  big_shops: 'Big shops',
}

function Change({ before, now }: { before: string; now: string }) {
  return (
    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
      <span className="text-muted-foreground">{before}</span>
      <ArrowRight className="h-3 w-3 text-muted-foreground" aria-label="now" />
      <span>{now}</span>
    </span>
  )
}

/** Purchases per week and the average purchase: the baseline months → the last 4 full weeks. */
export function FocusHabits({
  habits,
  baselineMonths,
}: {
  habits: HabitStats
  baselineMonths: string[]
}) {
  const money = (c: number | null) => (c === null ? '–' : formatWholeNZD(c))
  return (
    <div className="space-y-3">
      <dl className="divide-y rounded-lg border">
        {habits.lines.map((line) => (
          <div
            key={line.kind}
            className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-0.5 px-3 py-2.5 text-sm"
          >
            <dt className="font-medium">{NAMES[line.kind]}</dt>
            <dd className="text-right">
              <Change before={perWeek(line.before.per_week)} now={perWeek(line.now.per_week)} />
              <span className="text-muted-foreground"> a week</span>
            </dd>
            <dt className="text-[12px] text-muted-foreground">Average</dt>
            <dd className="text-right text-[13px]">
              <Change
                before={money(line.before.average_cents)}
                now={money(line.now.average_cents)}
              />
            </dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 text-[12px] text-muted-foreground">
        {habits.threshold_cents !== null && (
          <p>
            Big shop = <span className="font-mono">{formatWholeNZD(habits.threshold_cents)}</span>{' '}
            or more in one purchase. Anything smaller is a top-up.
          </p>
        )}
        <p>
          Now: the last 4 full weeks ({formatDay(habits.from)} – {formatDay(habits.to)})
          {habits.incomplete ? ', which include incomplete data' : ''}.{' '}
          {habits.no_baseline
            ? 'The old normal was entered by hand, so there are no earlier purchases to compare.'
            : `Before: ${describeMonths(baselineMonths)}.`}
        </p>
      </div>
    </div>
  )
}
