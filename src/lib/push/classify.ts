import { budgetState, expenseCents } from '@/lib/finance/amounts'
import { nzDate } from '@/lib/utils/month'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import type { PushEvent } from './types'

export interface ClassifyOptions {
  /** A single expense at or above this fires a large-spend alert. */
  largeSpendCents?: number
  /** An uncategorised expense at or above this (and below large) needs review. */
  reviewFloorCents?: number
}

const DEFAULT_LARGE = 30000
const DEFAULT_REVIEW_FLOOR = 5000

function fmt(cents: number): string {
  return new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 2,
  }).format(cents / 100)
}

/**
 * Pure. Candidate events from a snapshot: cap crossings for the current month, and
 * large/needs-review alerts for the transactions named in newTransactionIds. Dedupe keys
 * (type, subjectKey, periodKey) let the caller insert once; it never decides "already sent".
 */
export function classifyEvents(
  snapshot: FinancialSnapshot,
  newTransactionIds: string[],
  now: Date,
  options: ClassifyOptions = {}
): PushEvent[] {
  const large = options.largeSpendCents ?? DEFAULT_LARGE
  const reviewFloor = options.reviewFloorCents ?? DEFAULT_REVIEW_FLOOR
  const today = nzDate(now)
  const month = today.slice(0, 7)
  const monthStart = `${month}-01`
  const events: PushEvent[] = []

  // Cap crossings — month to date per expense category.
  const spendByCat = new Map<string, number>()
  for (const t of snapshot.transactions) {
    if (t.date < monthStart || t.date > today || !t.category_id) continue
    const spend = expenseCents(t.amount_cents, t.category?.type)
    if (spend === 0) continue
    spendByCat.set(t.category_id, (spendByCat.get(t.category_id) ?? 0) + spend)
  }
  const nameById = new Map(snapshot.categories.map((c) => [c.id, c.name]))
  for (const b of snapshot.budgets as { category_id: string; amount_cents: number }[]) {
    const actual = spendByCat.get(b.category_id) ?? 0
    const state = budgetState(actual, b.amount_cents)
    const name = nameById.get(b.category_id) ?? 'A category'
    const url = `/transactions?cat=${b.category_id}`
    if (state.over) {
      events.push({
        type: 'cap_100',
        subjectKey: b.category_id,
        periodKey: month,
        title: 'Budget cap reached',
        body: `${name} is over its ${fmt(b.amount_cents)} cap — ${fmt(actual)} spent this month.`,
        url,
        tag: `cap_100:${b.category_id}:${month}`,
      })
    } else if (state.approaching) {
      events.push({
        type: 'cap_80',
        subjectKey: b.category_id,
        periodKey: month,
        title: 'Approaching a budget cap',
        body: `${name} is at ${state.percent ?? 80}% of its ${fmt(b.amount_cents)} cap.`,
        url,
        tag: `cap_80:${b.category_id}:${month}`,
      })
    }
  }

  // Large / needs-review — only for newly imported transactions.
  const newIds = new Set(newTransactionIds)
  for (const t of snapshot.transactions) {
    if (!newIds.has(t.id)) continue
    const spend = expenseCents(t.amount_cents, t.category?.type)
    if (spend === 0) continue
    const merchant = t.merchant_name ?? t.description
    if (spend >= large) {
      events.push({
        type: 'large_spend',
        subjectKey: t.id,
        periodKey: '-',
        title: 'Large transaction',
        body: `${merchant} — ${fmt(spend)}.`,
        url: t.category_id ? `/transactions?cat=${t.category_id}` : '/transactions',
        tag: `large_spend:${t.id}`,
      })
    } else if (t.category_id === null && spend >= reviewFloor) {
      events.push({
        type: 'review_needed',
        subjectKey: t.id,
        periodKey: '-',
        title: 'Transaction needs a category',
        body: `${merchant} — ${fmt(spend)}.`,
        url: '/transactions',
        tag: `review_needed:${t.id}`,
      })
    }
  }

  return events
}
