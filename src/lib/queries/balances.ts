import { createClient } from '@/lib/supabase/server'
import { addDays } from '@/lib/bank/akahu'
import {
  latestBalance,
  reconcile,
  type BalancePoint,
  type ReconcileSpan,
} from '@/lib/finance/balances'
import { nzDate } from '@/lib/utils/month'
import { getFinancialSnapshot } from './financial-snapshot'
import { readAll } from './all-rows'

export interface AccountBalanceOverview {
  latest: BalancePoint | null
  points: BalancePoint[]
  spans: ReconcileSpan[]
}

/** financial_snapshot accepts at most 1461 days; older anchors are not reconciled. */
const MAX_RANGE_DAYS = 1460

/** Balance history for the active household (RLS), with reconciliation between anchors. */
export async function getBalanceOverview(): Promise<Record<string, AccountBalanceOverview>> {
  const supabase = await createClient()
  const points = await readAll<BalancePoint>((from, to) =>
    supabase
      .from('account_balances')
      .select('id, account_id, as_of, as_of_date, balance_cents, available_cents, source, note')
      .order('as_of_date', { ascending: false })
      .order('id')
      .range(from, to)
  )
  const result: Record<string, AccountBalanceOverview> = {}
  for (const p of points) {
    const entry = (result[p.account_id] ??= { latest: null, points: [], spans: [] })
    entry.points.push(p)
  }
  for (const entry of Object.values(result)) entry.latest = latestBalance(entry.points)

  const dates = points.map((p) => p.as_of_date).sort()
  if (dates.length < 2) return result
  const last = dates[dates.length - 1]!
  const windowStart = [dates[0]!, addDays(last, -MAX_RANGE_DAYS)].sort()[1]!
  const anchors = points.filter((p) => p.as_of_date >= windowStart)
  const { transactions } = await getFinancialSnapshot(windowStart, last)
  for (const span of reconcile(anchors, transactions, undefined, nzDate()))
    result[span.account_id]?.spans.push(span)
  return result
}
