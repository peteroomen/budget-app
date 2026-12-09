import { bankWarnings } from '@/lib/bank/status'
import { reconcile, type BalancePoint } from '@/lib/finance/balances'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import type { Account } from '@/types'
import type { McpData } from './data'
import { accountMonths, closedMonths, PARTIAL_GAP_DAYS } from '@/lib/finance/month-coverage'
import { addDays, money, monthsIn, type Period } from './common'

export {
  accountMonths,
  PARTIAL_GAP_DAYS,
  unreliableMonths,
  type AccountMonths,
} from '@/lib/finance/month-coverage'

export interface Coverage {
  complete: boolean
  warnings: string[]
  notes: string[]
}

/**
 * Data-completeness warnings for a period. Missing statements must never read as low spending,
 * so every aggregate tool returns this alongside its figures.
 */
export async function coverageFor(
  data: Pick<McpData, 'dataStart'>,
  accounts: Account[],
  snapshot: Pick<FinancialSnapshot, 'transactions' | 'bankLinks'>,
  period: Period,
  today: string,
  balances: BalancePoint[] = []
): Promise<Coverage> {
  const warnings: string[] = [...bankWarnings(snapshot.bankLinks ?? [])]
  const notes: string[] = []
  const months = monthsIn(period).filter((m) => m <= today.slice(0, 7))
  const closed = closedMonths(months, today)
  const perAccount = accountMonths(accounts, snapshot, period, today)
  // The household's first transaction overall, not just within this period.
  const firstDate = await data.dataStart()
  const dataStart = firstDate?.slice(0, 7) ?? null
  const empty = closed.filter(
    (m) => perAccount.every((a) => a.counts.get(m) === 0) && dataStart !== null && m >= dataStart
  )
  if (dataStart && months[0]! < dataStart)
    notes.push(
      `Imported data starts on ${firstDate}; earlier months have no data, not zero spending.`
    )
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
        `${name}: ${p.month} looks partial (${p.longest_gap_days >= PARTIAL_GAP_DAYS ? `${p.longest_gap_days} days with no transactions` : `${p.count} transactions vs about ${p.typical} usually`}).`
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
  for (const span of reconcile(inPeriod, snapshot.transactions, undefined, today)) {
    if (span.status === 'waiting')
      notes.push(
        `Balance on ${span.to.as_of_date} is newer than the imported transactions; the latest bank transactions have probably not arrived yet.`
      )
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
