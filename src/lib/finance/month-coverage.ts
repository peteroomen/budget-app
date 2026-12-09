import type { FinancialTransaction } from '@/lib/queries/financial-snapshot'
import type { Account } from '@/types'
import { median, monthsIn, type Period } from './months'

/*
 * Per-account month coverage: which closed months have no transactions (gaps) or look like a
 * statement that stops part-way (partial). Shared by the MCP connector and focus baselines, so
 * "complete month" means the same thing everywhere.
 */

export interface AccountMonths {
  account: Account
  counts: Map<string, number>
  first: string | null
  last: string | null
  gapMonths: string[]
  partialMonths: { month: string; count: number; typical: number; longest_gap_days: number }[]
}

/** Days with no transactions at a closed month's start, end or between two dates. */
export const PARTIAL_GAP_DAYS = 10

function longestGapDays(month: string, days: number[]): number {
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))]
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  if (!days.length) return last
  const sorted = [...new Set(days)].sort((a, b) => a - b)
  let longest = Math.max(sorted[0]! - 1, last - sorted[sorted.length - 1]!)
  for (let i = 1; i < sorted.length; i++)
    longest = Math.max(longest, sorted[i]! - sorted[i - 1]! - 1)
  return longest
}

/** A month is closed once today is past it; the current month is still in progress. */
export function closedMonths(months: string[], today: string): string[] {
  return months.filter((m) => m < today.slice(0, 7))
}

export function accountMonths(
  accounts: Account[],
  snapshot: { transactions: Pick<FinancialTransaction, 'account_id' | 'date'>[] },
  period: Period,
  today: string
): AccountMonths[] {
  const months = monthsIn(period).filter((m) => m <= today.slice(0, 7))
  const closed = closedMonths(months, today)
  return accounts.map((account) => {
    const rows = snapshot.transactions.filter((t) => t.account_id === account.id)
    const counts = new Map(months.map((m) => [m, 0]))
    for (const t of rows) {
      const m = t.date.slice(0, 7)
      if (counts.has(m)) counts.set(m, counts.get(m)! + 1)
    }
    const dates = rows.map((t) => t.date).sort()
    const withData = months.filter((m) => counts.get(m)! > 0)
    const gapMonths = closed.filter(
      (m) => counts.get(m) === 0 && withData.some((d) => d < m) && withData.some((d) => d > m)
    )
    const typical = median(closed.map((m) => counts.get(m)!).filter((n) => n > 0))
    // Partial: an account that is normally busy has a run of 10+ empty days in a closed month
    // (a statement that stops mid-month), or far fewer transactions than usual.
    const partialMonths =
      typical === null || typical < 10
        ? []
        : closed
            .filter((m) => counts.get(m)! > 0)
            .map((m) => ({
              month: m,
              count: counts.get(m)!,
              typical,
              longest_gap_days: longestGapDays(
                m,
                rows.filter((t) => t.date.startsWith(m)).map((t) => Number(t.date.slice(8, 10)))
              ),
            }))
            .filter((p) => p.longest_gap_days >= PARTIAL_GAP_DAYS || p.count < typical * 0.4)
    return {
      account,
      counts,
      first: dates[0] ?? null,
      last: dates[dates.length - 1] ?? null,
      gapMonths,
      partialMonths,
    }
  })
}

/** Closed months that are missing or partial for any busy account: unfit for baselines. */
export function unreliableMonths(perAccount: AccountMonths[]): Set<string> {
  const out = new Set<string>()
  for (const a of perAccount) {
    for (const p of a.partialMonths) out.add(p.month)
    for (const m of a.gapMonths) out.add(m)
  }
  return out
}
