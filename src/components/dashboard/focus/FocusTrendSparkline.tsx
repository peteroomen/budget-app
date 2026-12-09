'use client'

import { Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import type { FocusSeriesPoint } from '@/lib/queries/focus-dashboard'
import { formatWholeNZD, shortMonth } from './format'

const config: ChartConfig = { spend: { label: 'Spend', color: 'hsl(var(--chart-1))' } }

interface FocusTrendSparklineProps {
  series: FocusSeriesPoint[]
  baselineCents: number
  targetCents: number
}

interface DotProps {
  cx?: number
  cy?: number
  payload?: { complete: boolean; month: string }
}

/** Filled for a complete month, hollow for one still in progress or with missing data. */
function MonthDot({ cx, cy, payload }: DotProps) {
  if (cx === undefined || cy === undefined || !payload) return null
  return (
    <circle
      key={payload.month}
      cx={cx}
      cy={cy}
      r={3.5}
      strokeWidth={2}
      stroke="var(--color-spend)"
      fill={payload.complete ? 'var(--color-spend)' : 'hsl(var(--card))'}
    />
  )
}

/** Monthly spend since 3 months before the goal, with the old normal (dashed) and target. */
export function FocusTrendSparkline({
  series,
  baselineCents,
  targetCents,
}: FocusTrendSparklineProps) {
  if (series.length < 2) return null
  const data = series.map((p) => ({
    month: p.month,
    label: shortMonth(p.month),
    spend: p.spent_cents / 100,
    complete: p.complete,
  }))
  const max = Math.max(...data.map((d) => d.spend), baselineCents / 100, targetCents / 100)
  const summary = series
    .map((p) => `${shortMonth(p.month)} ${formatWholeNZD(p.spent_cents)}`)
    .join(', ')
  return (
    <div className="space-y-1">
      <ChartContainer
        config={config}
        className="aspect-auto h-14 w-full"
        role="img"
        aria-label={`Monthly spend: ${summary}. Old normal ${formatWholeNZD(baselineCents)}, target ${formatWholeNZD(targetCents)}.`}
      >
        <LineChart data={data} margin={{ top: 6, right: 6, bottom: 2, left: 6 }}>
          <XAxis dataKey="label" hide />
          <YAxis hide domain={[0, max * 1.08]} />
          <ReferenceLine
            y={baselineCents / 100}
            stroke="hsl(var(--muted-foreground))"
            strokeDasharray="4 3"
            strokeWidth={1}
          />
          <ReferenceLine y={targetCents / 100} stroke="hsl(var(--foreground))" strokeWidth={1} />
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => {
                  const p = payload?.[0]?.payload as (typeof data)[number] | undefined
                  if (!p) return null
                  return `${p.label}${p.complete ? '' : ' (incomplete)'}`
                }}
                formatter={(value) => (
                  <span className="font-mono tabular-nums">
                    {formatWholeNZD(Math.round(Number(value) * 100))}
                  </span>
                )}
              />
            }
          />
          <Line
            dataKey="spend"
            type="linear"
            stroke="var(--color-spend)"
            strokeWidth={2}
            dot={<MonthDot />}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
      <div className="flex items-center gap-3 text-[11px] text-muted-foreground" aria-hidden>
        <span className="flex items-center gap-1">
          <svg width="14" height="2">
            <line x1="0" y1="1" x2="14" y2="1" stroke="currentColor" strokeDasharray="3 2" />
          </svg>
          Old normal
        </span>
        <span className="flex items-center gap-1">
          <svg width="14" height="2" className="text-foreground">
            <line x1="0" y1="1" x2="14" y2="1" stroke="currentColor" />
          </svg>
          Target
        </span>
        <span className="flex items-center gap-1">
          <svg width="8" height="8">
            <circle cx="4" cy="4" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          Incomplete
        </span>
      </div>
    </div>
  )
}
