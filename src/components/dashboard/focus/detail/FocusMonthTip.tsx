import type { FocusDetailView } from '@/lib/finance/focus-detail-view'
import { formatDay, formatWholeNZD } from '../format'
import { TipRow } from './chart-key'
import { largeLabels, monthLabel, SERIES } from './detail-format'

/** Chart rows for the monthly trend, in dollars for Recharts; the cents point rides along. */
export type MonthRow = ReturnType<typeof toRows>[number]

export function toRows(view: FocusDetailView) {
  return view.months.map((p) => ({
    month: p.month,
    regular: p.regular_cents / 100,
    large: p.large_cents / 100,
    rolling: p.rolling_cents === null ? null : p.rolling_cents / 100,
    point: p,
  }))
}

export function MonthTip({ row, view }: { row: MonthRow; view: FocusDetailView }) {
  const p = row.point
  const names = largeLabels(view.goal.style)
  const status = p.in_progress
    ? `In progress${view.through ? ` · data to ${formatDay(view.through)}` : ''}`
    : p.complete
      ? null
      : 'Incomplete data: an account is missing or partial'
  return (
    <div className="grid min-w-[11rem] gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">{monthLabel(p.month)}</div>
      {status && <div className="text-muted-foreground">{status}</div>}
      <TipRow
        label={names.regular}
        value={formatWholeNZD(p.regular_cents)}
        color={SERIES.regular}
      />
      <TipRow label={names.large} value={formatWholeNZD(p.large_cents)} color={SERIES.large} />
      <TipRow label="Total" value={formatWholeNZD(p.spent_cents)} />
      {p.rolling_cents !== null && (
        <TipRow
          label="3-month avg"
          value={formatWholeNZD(p.rolling_cents)}
          color={SERIES.average}
          kind="line"
        />
      )}
      {p.target_cents !== null && (
        <TipRow
          label="Target"
          value={formatWholeNZD(p.target_cents)}
          color="hsl(var(--foreground))"
          kind="line"
        />
      )}
    </div>
  )
}
