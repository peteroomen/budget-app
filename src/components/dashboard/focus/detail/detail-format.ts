import type { FocusStyle } from '@/types'

/*
 * Series colours for the detail charts. Regular vs large purchases use the theme's dusty blue
 * and warm gold (chart-3, chart-2): that pair keeps its separation under colour-vision
 * deficiency in light and dark, where the sage/gold pair does not. Averages are sage
 * (chart-1) on both charts. Target and guide lines are the text colour; the old normal is
 * muted and dashed.
 */
export const SERIES = {
  regular: 'hsl(var(--chart-3))',
  large: 'hsl(var(--chart-2))',
  average: 'hsl(var(--chart-1))',
} as const
export const MUTED = 'hsl(var(--muted-foreground))'

const monthLong = new Intl.DateTimeFormat('en-NZ', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

/** "November 2026" for a `YYYY-MM` month. */
export function monthLabel(month: string): string {
  return monthLong.format(new Date(`${month}-01T00:00:00Z`))
}

/** Axis ticks in whole dollars: "$0", "$2,000", "$12K". */
export function axisDollars(dollars: number): string {
  if (dollars >= 10_000) return `$${Math.round(dollars / 1000)}K`
  return `$${Math.round(dollars).toLocaleString('en-NZ')}`
}

/** What the two stacked segments are called for a goal style. */
export function largeLabels(style: FocusStyle): { regular: string; large: string } {
  return style === 'lumpy'
    ? { regular: 'Top-ups', large: 'Big shops' }
    : { regular: 'Everyday', large: 'One-offs' }
}

const STEPS = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000]

/** Round y-axis ticks in dollars from 0, at most 5, with a little headroom above `max`. */
export function niceTicks(max: number): number[] {
  const top = Math.max(max * 1.05, 1)
  const step = STEPS.find((s) => top / s <= 4) ?? STEPS[STEPS.length - 1]!
  const count = Math.ceil(top / step)
  return Array.from({ length: count + 1 }, (_, i) => i * step)
}

/** "3.0" for a weekly rate; "–" when unknown. */
export function perWeek(rate: number | null): string {
  return rate === null ? '–' : rate.toFixed(1)
}
