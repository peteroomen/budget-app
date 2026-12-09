import type { WeekBucket } from '@/lib/finance/focus-detail'
import { formatDay, formatWholeNZD } from '../format'
import { TipRow } from './chart-key'
import { SERIES } from './detail-format'

export interface WeekRow {
  from: string
  spend: number
  average: number | null
  week: WeekBucket
}

interface DotProps {
  cx?: number
  cy?: number
  payload?: WeekRow
}

/** Filled for a complete week, hollow for the week in progress or one with missing data. */
export function WeekDot({ cx, cy, payload }: DotProps) {
  if (cx === undefined || cy === undefined || !payload) return null
  const open = payload.week.partial || payload.week.incomplete
  return (
    <circle
      key={payload.from}
      cx={cx}
      cy={cy}
      r={3.5}
      strokeWidth={2}
      stroke="var(--color-spend)"
      fill={open ? 'hsl(var(--background))' : 'var(--color-spend)'}
    />
  )
}

export function WeekTip({ row, through }: { row: WeekRow; through: string | null }) {
  const w = row.week
  const status = w.partial
    ? `In progress${through ? ` · data to ${formatDay(through)}` : ''}`
    : w.incomplete
      ? 'Incomplete data'
      : null
  return (
    <div className="grid min-w-[10rem] gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">
        {formatDay(w.from)} – {formatDay(w.to)}
      </div>
      {status && <div className="text-muted-foreground">{status}</div>}
      <TipRow
        label="Spend"
        value={formatWholeNZD(w.spent_cents)}
        color={SERIES.regular}
        kind="dot"
      />
      {w.average_cents !== null && (
        <TipRow
          label="4-week avg"
          value={formatWholeNZD(w.average_cents)}
          color={SERIES.average}
          kind="line"
        />
      )}
      {w.guide_cents !== null && (
        <TipRow
          label="Weekly guide"
          value={formatWholeNZD(w.guide_cents)}
          color="hsl(var(--foreground))"
          kind="line"
        />
      )}
    </div>
  )
}
