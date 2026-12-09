'use client'

import { addDays } from '@/lib/bank/akahu'
import { CartesianGrid, Customized, Line, LineChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import type { FocusDetailView } from '@/lib/finance/focus-detail-view'
import { formatDay, formatWholeNZD } from '../format'
import { ChartKey } from './chart-key'
import { GoalMarks, valueRuns } from './chart-marks'
import { WeekDot, WeekTip, type WeekRow as Row } from './FocusWeekMarks'
import { axisDollars, niceTicks, MUTED, SERIES } from './detail-format'

const config: ChartConfig = {
  spend: { label: 'Spend', color: SERIES.regular },
  average: { label: '4-week average', color: SERIES.average },
}

/** Spend per Mon–Sun week with the weekly guide and a 4-week moving average. */
export function FocusWeeklyChart({ view }: { view: FocusDetailView }) {
  if (!view.weeks.length)
    return <p className="text-sm text-muted-foreground">No transactions yet.</p>
  const rows: Row[] = view.weeks.map((w) => ({
    from: w.from,
    spend: w.spent_cents / 100,
    average: w.average_cents === null ? null : w.average_cents / 100,
    week: w,
  }))
  const guides = valueRuns(
    view.weeks.map((w) => ({
      label: w.from,
      value: w.guide_cents === null ? null : w.guide_cents / 100,
    }))
  )
  const max = Math.max(...rows.map((r) => r.spend), ...guides.map((g) => g.value))
  const ticks = niceTicks(max)
  const last = view.weeks[view.weeks.length - 1]!
  return (
    <div className="space-y-2">
      <ChartContainer
        config={config}
        className="aspect-auto h-48 w-full sm:h-56"
        role="img"
        aria-label={`Weekly spend for ${view.weeks.length} weeks to ${formatDay(addDays(last.from, 6))}: ${view.weeks
          .map((w) => `${formatDay(w.from)} ${formatWholeNZD(w.spent_cents)}`)
          .join(', ')}.`}
      >
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} strokeWidth={1} />
          <XAxis
            dataKey="from"
            tickLine={false}
            axisLine={false}
            tickMargin={6}
            minTickGap={16}
            tickFormatter={formatDay}
          />
          <YAxis
            width={52}
            tickLine={false}
            axisLine={false}
            ticks={ticks}
            domain={[0, ticks[ticks.length - 1]!]}
            tickFormatter={axisDollars}
          />
          <ChartTooltip
            cursor={{ stroke: 'hsl(var(--border))' }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as Row | undefined
              return active && row ? <WeekTip row={row} through={view.through} /> : null
            }}
          />
          <Customized component={<GoalMarks runs={guides} />} />
          <Line
            dataKey="average"
            type="monotone"
            stroke="var(--color-average)"
            strokeWidth={2}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="spend"
            type="linear"
            stroke="var(--color-spend)"
            strokeWidth={2}
            dot={<WeekDot />}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
      <ChartKey
        items={[
          { label: 'Spend a week', kind: 'dot', color: SERIES.regular },
          { label: '4-week avg', kind: 'line', color: SERIES.average },
          { label: 'Weekly guide', kind: 'line', color: 'hsl(var(--foreground))' },
          { label: 'In progress', kind: 'hollow', color: MUTED },
        ]}
      />
    </div>
  )
}
