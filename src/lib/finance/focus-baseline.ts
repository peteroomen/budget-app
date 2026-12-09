import { expenseCents } from '@/lib/finance/amounts'
import { accountMonths, unreliableMonths } from '@/lib/finance/month-coverage'
import { median, monthsIn, type Period } from '@/lib/finance/months'
import type { FinancialTransaction } from '@/lib/queries/financial-snapshot'
import type { Account, FocusStyle } from '@/types'

/** The "old normal" is the median of this many recent complete months. */
export const FOCUS_BASELINE_MONTHS = 6
/** Below this many complete months the household enters a baseline by hand. */
export const FOCUS_MIN_BASELINE_MONTHS = 3
/** How far back to look for complete months when recent ones are partial or missing. */
export const FOCUS_LOOKBACK_MONTHS = 12

export type BaselineTransaction = Pick<
  FinancialTransaction,
  'account_id' | 'date' | 'amount_cents' | 'category_id'
> & { category: Pick<NonNullable<FinancialTransaction['category']>, 'type'> | null }

export interface FocusBaseline {
  baseline_cents: number
  /** Months the median used, oldest first. */
  months: string[]
  /** Category spend in each of `months`, same order. */
  monthly_cents: number[]
  /** Closed months in the look-back window left out as missing, partial or empty. */
  skipped_months: string[]
}

export type FocusBaselineResult =
  | { data: FocusBaseline; error: null }
  | { data: null; error: string; months: string[] }

function monthsBefore(month: string, count: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 - count
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** The snapshot range a baseline needs: the look-back months up to today (for gap checks). */
export function focusBaselineWindow(today: string): Period {
  return { from: `${monthsBefore(today.slice(0, 7), FOCUS_LOOKBACK_MONTHS)}-01`, to: today }
}

/**
 * Median monthly spend in one category over the last 6 complete, closed months before the
 * start date. A month is complete when every busy account has transactions in it and none
 * looks partial (the same rule as the Claude connector), so a missing statement never reads
 * as a cheap month. Spend follows the app's rules: refunds reduce it, transfers are excluded.
 */
export function focusBaseline(input: {
  categoryId: string
  accounts: Account[]
  transactions: BaselineTransaction[]
  startOn: string
  today: string
}): FocusBaselineResult {
  const { categoryId, accounts, transactions, startOn, today } = input
  const window = focusBaselineWindow(today)
  const inWindow = transactions.filter((t) => t.date >= window.from && t.date <= window.to)
  const before = startOn.slice(0, 7) < today.slice(0, 7) ? startOn.slice(0, 7) : today.slice(0, 7)
  const candidates = monthsIn(window).filter((m) => m < before)
  const unreliable = unreliableMonths(
    accountMonths(accounts, { transactions: inWindow }, window, today)
  )
  const withData = new Set(inWindow.map((t) => t.date.slice(0, 7)))
  const complete = candidates.filter((m) => withData.has(m) && !unreliable.has(m))
  const months = complete.slice(-FOCUS_BASELINE_MONTHS)
  const firstUsed = months[0]
  const skipped = candidates.filter(
    (m) => !complete.includes(m) && firstUsed !== undefined && m > firstUsed
  )
  if (months.length < FOCUS_MIN_BASELINE_MONTHS)
    return {
      data: null,
      error: `Only ${months.length} complete month${months.length === 1 ? '' : 's'} of data before the start date (at least ${FOCUS_MIN_BASELINE_MONTHS} needed). Enter a baseline manually.`,
      months,
    }
  const monthly = months.map((m) =>
    inWindow
      .filter((t) => t.category_id === categoryId && t.date.startsWith(m))
      .reduce((sum, t) => sum + expenseCents(t.amount_cents, t.category?.type), 0)
  )
  const baseline = median(monthly) ?? 0
  if (baseline <= 0)
    return {
      data: null,
      error: 'No spending in this category over the baseline months. Enter a baseline manually.',
      months,
    }
  return {
    data: { baseline_cents: baseline, months, monthly_cents: monthly, skipped_months: skipped },
    error: null,
  }
}

/** 85% of the baseline, rounded down to the nearest $100 (never below $1). */
export function defaultFocusTarget(baselineCents: number): number {
  const hundreds = Math.floor((baselineCents * 85) / 1_000_000) * 10_000
  return hundreds > 0 ? hundreds : Math.max(100, Math.floor((baselineCents * 85) / 100))
}

/** Groceries come in big shops and top-ups; everything else is explained by one-offs. */
export function defaultFocusStyle(categoryName: string): FocusStyle {
  return categoryName.trim().toLowerCase() === 'groceries' ? 'lumpy' : 'one_off'
}
