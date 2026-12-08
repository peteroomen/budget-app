import { bankWarnings } from '@/lib/bank/status'
import { reconcile, type BalancePoint } from '@/lib/finance/balances'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import type { Account } from '@/types'
import { addDays, median, money, monthsIn, type Period } from './common'

export interface Coverage {
  complete: boolean
  warnings: string[]
  notes: string[]
}

export interface AccountMonths {
  account: Account
  counts: Map<string, number>
  first: string | null
  last: string | null
  gapMonths: string[]
  partialMonths: { month: string; count: number; typical: number }[]
}

/** A month is closed once today is past it; the current month is still in progress. */
function closedMonths(months: string[], today: string): string[] {
  return months.filter((m) => m < today.slice(0, 7))
}

export function accountMonths(
  accounts: Account[],
  snapshot: Pick<FinancialSnapshot, 'transactions'>,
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
    const partialMonths =
      typical === null || typical < 10
        ? []
        : closed
            .filter((m) => counts.get(m)! > 0 && counts.get(m)! < typical * 0.4)
            .map((m) => ({ month: m, count: counts.get(m)!, typical }))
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

/**
 * Data-completeness warnings for a period. Missing statements must never read as low spending,
 * so every aggregate tool returns this alongside its figures.
 */
export function coverageFor(
  accounts: Account[],
  snapshot: Pick<FinancialSnapshot, 'transactions' | 'bankLinks'>,
  period: Period,
  today: string,
  balances: BalancePoint[] = []
): Coverage {
  const warnings: string[] = [...bankWarnings(snapshot.bankLinks ?? [])]
  const notes: string[] = []
  const months = monthsIn(period).filter((m) => m <= today.slice(0, 7))
  const closed = closedMonths(months, today)
  const perAccount = accountMonths(accounts, snapshot, period, today)
  const empty = closed.filter((m) => perAccount.every((a) => a.counts.get(m) === 0))
  if (empty.length)
    warnings.push(
      `No transactions at all for ${empty.join(', ')}. Statements are probably missing; do not read this as low spending.`
    )
  for (const a of perAccount) {
    const name = a.account.name
    if (!a.first) {
      notes.push(`${name}: no transactions in this period.`)
      continue
    }
    const gaps = a.gapMonths.filter((m) => !empty.includes(m))
    if (gaps.length) warnings.push(`${name}: no transactions in ${gaps.join(', ')}.`)
    for (const p of a.partialMonths)
      warnings.push(
        `${name}: ${p.month} looks partial (${p.count} transactions vs about ${p.typical} in a typical month).`
      )
    // Only meaningful at the end of the period: no rows in its last 10 days (up to today).
    const end = period.to < today ? period.to : today
    const staleAfter = addDays(end, -10)
    if (end >= addDays(today, -40) && a.last && a.last < staleAfter)
      warnings.push(
        `${name}: no transactions after ${a.last}; recent statements may not be imported.`
      )
  }
  const inPeriod = balances.filter((b) => b.as_of_date >= period.from && b.as_of_date <= period.to)
  for (const span of reconcile(inPeriod, snapshot.transactions)) {
    if (span.status !== 'gap') continue
    const name = accounts.find((a) => a.id === span.account_id)?.name ?? 'An account'
    warnings.push(
      `${name}: balances between ${span.from.as_of_date} and ${span.to.as_of_date} differ from the imported transactions by ${money(span.unexplained_cents)} (missing or duplicated transactions).`
    )
  }
  if (period.to >= today)
    notes.push(`${today.slice(0, 7)} is in progress; figures are month-to-date.`)
  return { complete: warnings.length === 0, warnings, notes }
}
