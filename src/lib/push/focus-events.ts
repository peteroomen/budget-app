import { addDays } from '@/lib/bank/akahu'
import { expenseCents } from '@/lib/finance/amounts'
import { dataThrough, monthlySeries } from '@/lib/finance/focus-calc'
import { goalsForMonth } from '@/lib/finance/focus-goals'
import { focusSectionView, type FocusCardView } from '@/lib/finance/focus-view'
import {
  dayLabel,
  focusWeeklyLines,
  focusWeeklySummary,
  isFocusWeeklyTime,
  isoWeekOf,
  wholeDollars,
} from '@/lib/finance/focus-weekly'
import { accountMonths, unreliableMonths } from '@/lib/finance/month-coverage'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import { monthDateRange, nzDate, prevMonth } from '@/lib/utils/month'
import type { Account, FocusGoal } from '@/types'
import type { PushEvent } from './types'

/*
 * Focus push events. Pure and deterministic: text is built from the dashboard's own numbers,
 * with no AI. Dedupe keys go to `notification_events`; this never decides "already sent".
 */

/** More than this share over pace sends `focus_pace`. */
export const FOCUS_PACE_OVER_RATIO = 0.15
/** Purchases older than this when they land are too late to be useful feedback. */
export const AFTER_SPEND_MAX_AGE_DAYS = 7
/** A closed month is only judged once data runs this many days past its end (late settles). */
export const WIN_SETTLE_DAYS = 3
/** Saved-vs-old-normal milestones, in cents. */
export const SAVED_MILESTONES_CENTS = [50_000, 100_000, 250_000, 500_000]

export interface FocusEventInput {
  goals: FocusGoal[]
  accounts: Account[]
  snapshot: Pick<FinancialSnapshot, 'transactions' | 'categories'>
  /** First date of the snapshot (coverage is judged from here). */
  from: string
  /** Bank-feed transactions that just landed (statement imports don't count). */
  newBankTransactionIds: string[]
  now: Date
}

const monthName = new Intl.DateTimeFormat('en-NZ', { month: 'long', timeZone: 'UTC' })

function trimText(value: string, max = 40): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function afterSpendEvent(
  card: FocusCardView,
  tx: FinancialSnapshot['transactions'],
  newIds: Set<string>,
  today: string
): PushEvent | null {
  const { dateFrom } = monthDateRange(today.slice(0, 7))
  const oldest = addDays(today, -AFTER_SPEND_MAX_AGE_DAYS)
  const landed = tx
    .filter(
      (t) =>
        newIds.has(t.id) &&
        t.category_id === card.goal.category_id &&
        t.date >= dateFrom &&
        t.date >= oldest &&
        t.date <= today &&
        t.amount_cents < 0 &&
        expenseCents(t.amount_cents, t.category?.type) > 0
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.amount_cents - b.amount_cents)
  const latest = landed[0]
  if (!latest) return null
  const more = landed.length > 1 ? ` (+${landed.length - 1} more)` : ''
  const merchant = trimText(latest.merchant_name ?? latest.description)
  const left =
    card.left.remaining_cents >= 0
      ? `${wholeDollars(card.left.remaining_cents)} left this month` +
        (card.left.per_week_cents !== null
          ? `, about ${wholeDollars(card.left.per_week_cents)} a week.`
          : '.')
      : `${wholeDollars(card.left.over_cents)} over the ${wholeDollars(card.goal.target_cents)} target this month.`
  return {
    type: 'focus_after_spend',
    subjectKey: card.goal.category_id,
    periodKey: today,
    title: card.category.name,
    body: `${card.category.name}: ${wholeDollars(-latest.amount_cents)} at ${merchant} on ${dayLabel(latest.date)}${more}. ${left}`,
    url: '/dashboard',
    tag: `focus_after_spend:${card.goal.category_id}:${today}`,
  }
}

function paceEvent(card: FocusCardView, through: string | null, today: string): PushEvent | null {
  const { pace } = card
  // `waiting` (stale data) never reaches here: only a fresh `over` pace counts.
  if (pace.state !== 'over' || through === null) return null
  if (pace.over_ratio !== null && pace.over_ratio <= FOCUS_PACE_OVER_RATIO) return null
  const week = isoWeekOf(today)
  return {
    type: 'focus_pace',
    subjectKey: card.goal.category_id,
    periodKey: week,
    title: `${card.category.name} is over pace`,
    body: `${card.category.name} is ${wholeDollars(pace.delta_cents)} over pace for ${dayLabel(through)}: ${wholeDollars(card.spent_cents)} spent against ${wholeDollars(pace.pace_cents)}.`,
    url: '/dashboard',
    tag: `focus_pace:${card.goal.category_id}:${week}`,
  }
}

/** Pure. Candidate focus events for a household at `now`. */
export function classifyFocusEvents(input: FocusEventInput): PushEvent[] {
  const { goals, accounts, snapshot, from, now } = input
  if (!goals.length) return []
  const today = nzDate(now)
  const month = today.slice(0, 7)
  const tx = snapshot.transactions
  const view = focusSectionView({ goals, accounts, snapshot, month, today, from })
  const through = dataThrough(accounts, tx, today)
  const cards = view.kind === 'current' ? view.cards.filter((c) => !c.upcoming) : []
  const newIds = new Set(input.newBankTransactionIds)
  const events: PushEvent[] = []

  for (const card of cards) {
    const spend = newIds.size ? afterSpendEvent(card, tx, newIds, today) : null
    if (spend) events.push(spend)
    const pace = paceEvent(card, through, today)
    if (pace) events.push(pace)
  }

  if (isFocusWeeklyTime(now)) {
    const summary = focusWeeklySummary({
      goals,
      categories: snapshot.categories,
      transactions: tx,
      through,
      today,
    })
    if (summary)
      events.push({
        type: 'focus_weekly',
        subjectKey: 'household',
        periodKey: summary.week_key,
        title: 'Focus: last week',
        body: focusWeeklyLines(summary).join('\n'),
        url: '/dashboard',
        tag: `focus_weekly:${summary.week_key}`,
      })
  }

  // Wins: only for the month just closed, once data has run past its end, never on an
  // incomplete month.
  const last = prevMonth(month)
  const lastEnd = monthDateRange(last).dateTo
  const settled = through !== null && through >= addDays(lastEnd, WIN_SETTLE_DAYS)
  if (settled) {
    const unreliable = unreliableMonths(
      accountMonths(accounts, snapshot, { from, to: today }, today)
    )
    const started = goals.filter((g) => g.started_on <= today)
    for (const goal of goalsForMonth(started, last)) {
      const point = monthlySeries({
        transactions: tx,
        categoryId: goal.category_id,
        from: last,
        to: last,
        today,
        unreliable,
      })[0]
      if (!point?.complete || point.spent_cents >= goal.target_cents) continue
      const card = cards.find((c) => c.goal.category_id === goal.category_id)
      const name = snapshot.categories.find((c) => c.id === goal.category_id)?.name ?? 'Category'
      const underNormal = goal.baseline_cents - point.spent_cents
      const stepDown = card?.step_down
        ? ` Under target twice in a row. Lower it to ${wholeDollars(card.step_down.suggested_cents)}?`
        : ''
      events.push({
        type: 'focus_win',
        subjectKey: goal.category_id,
        periodKey: last,
        title: `${name}: under target`,
        body:
          `${monthName.format(new Date(`${last}-01T00:00:00Z`))} ${name.toLowerCase()}: ` +
          `${wholeDollars(point.spent_cents)}, ${wholeDollars(goal.target_cents - point.spent_cents)} under the ${wholeDollars(goal.target_cents)} target` +
          (underNormal > 0 ? ` and ${wholeDollars(underNormal)} under your old normal.` : '.') +
          stepDown,
        url: '/dashboard',
        tag: `focus_win:${goal.category_id}:${last}`,
      })
    }
  }

  // Milestones: the saved total counts complete months only; hold off while any judged month
  // is incomplete or the month just closed hasn't settled.
  if (view.kind === 'current' && view.saved.skipped.length === 0) {
    const countsLast = view.saved.counted.some((c) => c.month === last)
    if (!countsLast || settled)
      for (const m of SAVED_MILESTONES_CENTS)
        if (view.saved.total_cents >= m)
          events.push({
            type: 'focus_win',
            subjectKey: 'saved',
            periodKey: String(m),
            title: `${wholeDollars(m)} saved`,
            body: `You've spent ${wholeDollars(view.saved.total_cents)} less than your old normal since your focus goals started.`,
            url: '/dashboard',
            tag: `focus_win:saved:${m}`,
            collapseKey: 'focus_win:saved',
          })
  }

  return events
}
