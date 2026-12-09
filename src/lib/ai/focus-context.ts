import { daysBetween } from '@/lib/finance/focus-calc'
import { goalStartedOn } from '@/lib/finance/focus-results'
import type { FocusCardView, FocusSectionView } from '@/lib/finance/focus-view'
import type { FocusGoal } from '@/types'

/*
 * The chat's compact "Focus goals" block: one short group of lines per active goal, built from
 * the dashboard's own view model so chat and dashboard always agree. Read-only: the chat has
 * no focus write tool, so the assistant can only suggest a target change in words.
 */

type CurrentFocusView = Extract<FocusSectionView, { kind: 'current' }>

export type ChatFocus = { view: CurrentFocusView; goals: FocusGoal[] } | { error: string }

const dollars = (cents: number) =>
  `${cents < 0 ? '-' : ''}$${Math.round(Math.abs(cents) / 100).toLocaleString('en-NZ')}`
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const pct = (ratio: number) => `${Math.abs(Math.round(ratio * 100))}%`
const versus = (ratio: number | null) =>
  ratio === null ? '' : `, ${pct(ratio)} ${ratio > 0 ? 'above' : 'below'} old normal`

function freshness(through: string | null, stale: boolean, today: string): string {
  if (through === null)
    return 'No transactions yet this period, so there is no pace; say figures are waiting for transactions.'
  if (!stale) return `Data to ${through}. Pace is measured to this date, not today.`
  return `Data to ${through} (${daysBetween(through, today)} days before today): STALE. Say the figures are waiting for recent transactions; do not call pace ahead, behind, on track or a win.`
}

function savedLine(view: CurrentFocusView): string {
  const { saved, estimate_cents } = view
  const estimate =
    estimate_cents === null
      ? ''
      : ` This month estimate (not counted, not a result): about ${dollars(Math.abs(estimate_cents))} ${estimate_cents >= 0 ? 'below' : 'above'} old normal.`
  const skipped = saved.skipped.length
    ? ` ${saved.skipped.length} incomplete goal-month(s) left out.`
    : ''
  if (!saved.counted.length)
    return `Saved vs old normal: no complete month yet${saved.first_result_on ? `; first result on ${saved.first_result_on}` : ''}.${skipped}${estimate}`
  const total = saved.total_cents
  return `Saved vs old normal (complete months since each goal started): ${dollars(Math.abs(total))} ${total >= 0 ? 'below' : 'above'} old normal over ${saved.counted.length} goal-month(s).${skipped}${estimate}`
}

function cardLines(card: FocusCardView, goals: FocusGoal[], stale: boolean): string[] {
  const { goal, category, pace, left, rolling, three_month: avg, week } = card
  const lumpy = goal.style === 'lumpy'
  const since = goalStartedOn(goals, goal)
  const baseline = goal.baseline_months.length
    ? `median of ${goal.baseline_months.join(', ')}`
    : 'entered manually'
  const head = `### ${category.name} (${lumpy ? 'lumpy: big shops + top-ups' : 'one-offs flagged'})`
  const terms = `Old normal ${dollars(goal.baseline_cents)}/month (${baseline}). Target ${dollars(goal.target_cents)}/month${goal.started_on !== since ? ` since ${goal.started_on}` : ''}. Goal ${card.upcoming ? 'starts' : 'since'} ${since}.`
  if (card.upcoming)
    return [
      head,
      terms,
      `Not started: ${dollars(card.spent_cents)} spent this month so far, not judged against the goal.`,
    ]
  const lines = [head, terms]
  const paceText =
    pace.state === 'waiting'
      ? 'pace withheld (stale data)'
      : `pace by day ${pace.day} of ${pace.days_in_month} is ${dollars(pace.pace_cents)}, ${pace.state} pace by ${dollars(Math.abs(pace.delta_cents))}`
  lines.push(
    `Month to date: ${dollars(card.spent_cents)} of ${dollars(goal.target_cents)}; ${paceText}.`
  )
  lines.push(
    left.remaining_cents < 0
      ? `Over target by ${dollars(left.over_cents)}.`
      : `Left: ${dollars(left.remaining_cents)}${left.per_week_cents === null ? '' : `, about ${dollars(left.per_week_cents)} a week for ${left.days_left} days`}${stale ? ' (before any unloaded transactions)' : ''}.`
  )
  if (rolling)
    lines.push(
      `Last 4 weeks (${rolling.from} to ${rolling.to}): ${dollars(rolling.spent_cents)} vs ${dollars(rolling.normal_cents)} old normal for 28 days${versus(rolling.change_ratio)}${rolling.incomplete ? '; includes an incomplete month' : ''}.`
    )
  lines.push(
    avg
      ? `3-month average (${avg.months.join(', ')}): ${dollars(avg.average_cents)}${versus(avg.change_ratio)}.`
      : '3-month average: no complete months yet.'
  )
  if (week) {
    const split =
      week.big_shops === null
        ? ''
        : ` (${count(week.big_shops, 'big shop')}, ${count(week.top_ups ?? 0, 'top-up')})`
    lines.push(
      `This week (${week.from} to ${week.to}): ${dollars(week.spent_cents)} of ${dollars(week.guide_cents)} weekly guide; ${count(week.purchases.count, 'purchase')}${split}.`
    )
  }
  if (card.earlier_big_shops?.length)
    lines.push(
      `Big shops (${dollars(card.big_shop_threshold_cents ?? 0)}+) in the last 4 weeks before this month: ${card.earlier_big_shops.map((s) => `${s.date} ${dollars(s.cents)}`).join(', ')}.`
    )
  if (card.one_offs?.length)
    lines.push(
      `One-offs this month: ${card.one_offs.map((o) => `${o.merchant} ${dollars(o.amount_cents)} (${o.date})`).join('; ')}.`
    )
  if (card.step_down)
    lines.push(
      `Under target in ${card.step_down.months.join(' and ')}: lowering the target to ${dollars(card.step_down.suggested_cents)} could be suggested (in words only).`
    )
  return lines
}

export function formatFocusContext(focus: ChatFocus | null, today: string): string[] {
  if (focus === null) return []
  if ('error' in focus)
    return [
      '## Focus goals',
      'Focus goal figures could not be loaded. Say so if asked; do not guess them.',
      '',
    ]
  const { view, goals } = focus
  const cards = view.cards.filter((c) => c.goal.ended_on === null)
  if (!cards.length) return []
  return [
    '## Focus goals (cut-back targets the household chose; read-only)',
    freshness(view.through, view.stale, today),
    savedLine(view),
    ...cards.flatMap((c) => cardLines(c, goals, view.stale)),
    '',
  ]
}
