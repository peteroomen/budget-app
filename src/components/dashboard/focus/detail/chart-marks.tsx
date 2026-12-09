/*
 * Small SVG marks shared by the focus detail charts: horizontal runs (target and guide lines
 * that follow the goal row active each month or week), the goal-start marker, a hatch pattern
 * for incomplete periods.
 */

export interface ValueRun {
  from: string
  to: string
  value: number
}

/** Consecutive x labels that share the same non-null value, so a line can follow each run. */
export function valueRuns(points: { label: string; value: number | null }[]): ValueRun[] {
  const runs: ValueRun[] = []
  points.forEach((p, i) => {
    if (p.value === null) return
    const last = runs[runs.length - 1]
    if (last && points[i - 1]?.value === p.value) last.to = p.label
    else runs.push({ from: p.label, to: p.label, value: p.value })
  })
  return runs
}

interface AxisScale {
  (value: string): number | undefined
  bandwidth?: () => number
  domain: () => string[]
}

interface ChartState {
  xAxisMap?: Record<string, { scale: AxisScale }>
  yAxisMap?: Record<string, { scale: (value: number) => number }>
  offset?: { top: number; height: number; left: number; width: number }
}

/** A category's slot on the x axis: its left edge and width (bands, or the gap between points). */
function slot(scale: AxisScale, label: string): { x: number; width: number } | null {
  const x = scale(label)
  if (x === undefined) return null
  const band = scale.bandwidth?.() ?? 0
  if (band > 0) return { x, width: band }
  const domain = scale.domain()
  const step =
    domain.length > 1 ? Math.abs((scale(domain[1]!) ?? 0) - (scale(domain[0]!) ?? 0)) : 24
  return { x: x - step / 2, width: step }
}

/**
 * Goal marks drawn from the chart's own scales (pass to Recharts' `Customized`): a solid line
 * across each run of one target (or weekly guide) value, and a vertical marker at the left
 * edge of each month a goal started.
 */
export function GoalMarks(props: ChartState & { runs: ValueRun[]; starts?: string[] }) {
  const xScale = props.xAxisMap ? Object.values(props.xAxisMap)[0]?.scale : undefined
  const yScale = props.yAxisMap ? Object.values(props.yAxisMap)[0]?.scale : undefined
  if (!xScale || !yScale || !props.offset) return null
  const { top, height, left, width } = props.offset
  const clamp = (x: number) => Math.min(Math.max(x, left), left + width)
  return (
    <g pointerEvents="none">
      {props.runs.map((run) => {
        const a = slot(xScale, run.from)
        const b = slot(xScale, run.to)
        if (!a || !b) return null
        const y = yScale(run.value)
        return (
          <line
            key={`${run.from}-${run.value}`}
            x1={clamp(a.x + 1)}
            x2={clamp(b.x + b.width - 1)}
            y1={y}
            y2={y}
            stroke="hsl(var(--foreground))"
            strokeWidth={1.5}
            strokeLinecap="round"
          />
        )
      })}
      {(props.starts ?? []).map((label) => {
        const a = slot(xScale, label)
        if (!a) return null
        return (
          <g key={label}>
            <line
              x1={a.x}
              x2={a.x}
              y1={top}
              y2={top + height}
              stroke="hsl(var(--muted-foreground))"
              strokeWidth={1}
            />
            <text
              x={a.x - 4}
              y={top + 9}
              fontSize={10}
              textAnchor="end"
              fill="hsl(var(--muted-foreground))"
            >
              Goal
            </text>
          </g>
        )
      })}
    </g>
  )
}

/** 45° stripes in a series colour: the fill for an incomplete period's bar. */
export function HatchPattern({ id, color }: { id: string; color: string }) {
  return (
    <pattern
      id={id}
      width="5"
      height="5"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width="5" height="5" fill={color} opacity={0.15} />
      <line x1="0" y1="0" x2="0" y2="5" stroke={color} strokeWidth="2.5" />
    </pattern>
  )
}
