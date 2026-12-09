import { accountMonths, type AccountMonths } from '@/lib/finance/month-coverage'
import { missingRanges, type MissingRange } from '@/lib/finance/data-health'
import type { Account } from '@/types'
import { getFinancialSnapshot } from './financial-snapshot'

export interface AccountDataHealth {
  months: AccountMonths
  missing: MissingRange[]
}

/** The months shown in the coverage strip: this month and the 12 before it. */
export const HEALTH_MONTHS = 13

export function healthWindowStart(today: string): string {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7)) - (HEALTH_MONTHS - 1)
  const d = new Date(Date.UTC(y, m - 1, 1))
  return d.toISOString().slice(0, 10)
}

/** Per-account month coverage and missing date ranges for the active household (RLS). */
export async function getDataHealth(
  accounts: Account[],
  today: string
): Promise<Record<string, AccountDataHealth>> {
  const period = { from: healthWindowStart(today), to: today }
  const snapshot = await getFinancialSnapshot(period.from, period.to)
  const result: Record<string, AccountDataHealth> = {}
  for (const months of accountMonths(accounts, snapshot, period, today)) {
    const dates = snapshot.transactions
      .filter((t) => t.account_id === months.account.id)
      .map((t) => t.date)
    result[months.account.id] = { months, missing: missingRanges(dates) }
  }
  return result
}
