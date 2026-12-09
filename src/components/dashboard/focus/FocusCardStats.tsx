import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { FocusCardView } from '@/lib/queries/focus-dashboard'
import { formatWholeNZD, shortMonth, versusNormal } from './format'

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}

const money = (cents: number) => (
  <span className="font-mono tabular-nums">{formatWholeNZD(cents)}</span>
)

function weekDetail(week: NonNullable<FocusCardView['week']>): string {
  const p = week.purchases
  const avg = p.average_cents === null ? '' : ` · avg ${formatWholeNZD(p.average_cents)}`
  const usual =
    p.baseline_weekly_count === null
      ? ''
      : ` · usually ${p.baseline_weekly_count.toFixed(1)} a week` +
        (p.baseline_average_cents === null ? '' : ` at ${formatWholeNZD(p.baseline_average_cents)}`)
  const count =
    week.top_ups !== null
      ? `${week.top_ups} top-up${week.top_ups === 1 ? '' : 's'}` +
        (week.big_shops ? ` + ${week.big_shops} big shop${week.big_shops === 1 ? '' : 's'}` : '')
      : `${p.count} purchase${p.count === 1 ? '' : 's'}`
  return `${count}${avg}${usual}`
}

/** Left to spend, last 4 weeks, 3-month average and this week, for one focus card. */
export function FocusCardStats({ card }: { card: FocusCardView }) {
  const { left, rolling, three_month: avg, week, pace } = card
  return (
    <dl className="space-y-1.5">
      <Row label="Left">
        {left.remaining_cents < 0 ? (
          <span className="text-destructive">Over by {money(left.over_cents)}</span>
        ) : (
          <>
            {money(left.remaining_cents)}
            {left.per_week_cents !== null && pace.state !== 'waiting' && (
              <span className="text-muted-foreground">
                {' '}
                · about {money(left.per_week_cents)} a week
              </span>
            )}
          </>
        )}
      </Row>
      {rolling && (
        <Row label="Last 4 weeks">
          {money(rolling.spent_cents)}
          <span className="text-muted-foreground">
            {' · '}
            {rolling.incomplete ? 'incomplete data' : versusNormal(rolling.change_ratio)}
          </span>
        </Row>
      )}
      {avg && (
        <Row
          label={
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger className="underline decoration-dotted underline-offset-4">
                  3-month avg
                </TooltipTrigger>
                <TooltipContent>
                  Complete months: {avg.months.map(shortMonth).join(', ')}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          }
        >
          {money(avg.average_cents)}
          <span className="text-muted-foreground"> · {versusNormal(avg.change_ratio)}</span>
        </Row>
      )}
      {week && (
        <Row label="This week">
          {money(week.spent_cents)} <span className="text-muted-foreground">of</span>{' '}
          {money(week.guide_cents)}
          <span className="block text-[11.5px] text-muted-foreground">{weekDetail(week)}</span>
        </Row>
      )}
    </dl>
  )
}
