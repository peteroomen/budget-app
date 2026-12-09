'use client'

import { useId } from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  Customized,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import type { FocusDetailView } from '@/lib/finance/focus-detail-view'
import { formatWholeNZD, shortMonth } from '../format'
import { BarSegment, type SegmentProps } from './BarSegment'
import { ChartKey } from './chart-key'
import { GoalMarks, HatchPattern, valueRuns } from './chart-marks'
import { MonthTip, toRows, type MonthRow as Row } from './FocusMonthTip'
import { axisDollars, niceTicks, largeLabels, monthLabel, MUTED, SERIES } from './detail-format'

/** Monthly spend, split into regular and large purchases, with the averages and goal lines. */
export function FocusMonthlyChart({ view }: { view: FocusDetailView }) {
  const hatch = `hatch-${useId().replace(/:/g, '')}`
  const rows = toRows(view)
  const names = largeLabels(view.goal.style)
  const config: ChartConfig = {
    regular: { label: names.regular, color: SERIES.regular },
    large: { label: names.large, color: SERIES.large },
    rolling: { label: '3-month average', color: SERIES.average },
  }
  const baseline = view.goal.baseline_cents / 100
  const targets = valueRuns(
    view.months.map((p) => ({
      label: p.month,
      value: p.target_cents === null ? null : p.target_cents / 100,
    }))
  )
  const max = Math.max(
    ...rows.map((r) => r.regular + r.large),
    baseline,
    ...targets.map((t) => t.value)
  )
  // Top-ups sit at the baseline; big shops stack on top with a 2px surface gap between.
  const ticks = niceTicks(max)
  const segment = (props: unknown, key: 'regular' | 'large') => {
    const p = props as Pick<SegmentProps, 'x' | 'y' | 'width' | 'height'> & { payload: Row }
    return (
      <BarSegment
        x={p.x}
        y={p.y}
        width={p.width}
        height={p.height}
        fill={p.payload.point.complete ? `var(--color-${key})` : `url(#${hatch}-${key})`}
        roundTop={key === 'large' || p.payload.large <= 0}
        gapBelow={key === 'large' && p.payload.regular > 0}
      />
    )
  }
  const summary = view.months
    .map(
      (p) =>
        `${monthLabel(p.month)} ${formatWholeNZD(p.spent_cents)}${p.complete ? '' : ' (incomplete)'}`
    )
    .join(', ')
  return (
    <div className="space-y-2">
      <ChartContainer
        config={config}
        className="aspect-auto h-56 w-full sm:h-64"
        role="img"
        aria-label={`Monthly spend: ${summary}. Old normal ${formatWholeNZD(view.goal.baseline_cents)}.`}
      >
        <ComposedChart
          data={rows}
          margin={{ top: 14, right: 4, bottom: 0, left: 0 }}
          barCategoryGap="22%"
        >
          <defs>
            <HatchPattern id={`${hatch}-regular`} color={SERIES.regular} />
            <HatchPattern id={`${hatch}-large`} color={SERIES.large} />
          </defs>
          <CartesianGrid vertical={false} strokeWidth={1} />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tickMargin={6}
            minTickGap={4}
            tickFormatter={(m: string) =>
              m.endsWith('-01') ? `${shortMonth(m)} ${m.slice(2, 4)}` : shortMonth(m)
            }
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
            cursor={{ fill: 'hsl(var(--muted))', opacity: 0.6 }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as Row | undefined
              return active && row ? <MonthTip row={row} view={view} /> : null
            }}
          />
          <Bar
            dataKey="regular"
            stackId="m"
            maxBarSize={24}
            isAnimationActive={false}
            shape={(props: unknown) => segment(props, 'regular')}
          />
          <Bar
            dataKey="large"
            stackId="m"
            maxBarSize={24}
            isAnimationActive={false}
            shape={(props: unknown) => segment(props, 'large')}
          />
          <ReferenceLine
            y={baseline}
            stroke={MUTED}
            strokeDasharray="4 3"
            strokeWidth={1.5}
            ifOverflow="extendDomain"
          />
          <Customized
            component={
              <GoalMarks
                runs={targets}
                starts={view.starts.filter((m) => view.months.some((p) => p.month === m))}
              />
            }
          />
          <Line
            dataKey="rolling"
            type="monotone"
            stroke="var(--color-rolling)"
            strokeWidth={2}
            dot={{
              r: 3,
              strokeWidth: 2,
              stroke: 'hsl(var(--background))',
              fill: 'var(--color-rolling)',
            }}
            activeDot={{ r: 4.5, strokeWidth: 2, stroke: 'hsl(var(--background))' }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ChartContainer>
      <ChartKey
        items={[
          { label: names.regular, kind: 'swatch', color: SERIES.regular },
          { label: names.large, kind: 'swatch', color: SERIES.large },
          { label: '3-month avg', kind: 'line', color: SERIES.average },
          { label: 'Target', kind: 'line', color: 'hsl(var(--foreground))' },
          { label: 'Old normal', kind: 'dashed', color: MUTED },
          { label: 'Incomplete', kind: 'hatch', color: MUTED },
        ]}
      />
    </div>
  )
}
