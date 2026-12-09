import { getFinancialSnapshot } from './financial-snapshot'
import { getAccounts } from './accounts'
import { getFocusGoals } from './focus'
import { monthDateRange, prevMonth } from '@/lib/utils/month'
import { addMonths } from '@/lib/finance/months'
import { SUMMARY_FOCUS_LOOKBACK_MONTHS, summaryFromSnapshot } from '@/lib/finance/summary-calc'

export type {
  CategorySummaryRow,
  MerchantSummaryRow,
  NotedTransactionRow,
  SummaryContext,
} from '@/lib/finance/summary-calc'
export { buildSummaryPrompt } from '@/lib/finance/summary-calc'

export async function getSummaryContext(month: string) {
  const { dateTo } = monthDateRange(month)
  const goals = await getFocusGoals()
  // With focus goals, read a few earlier months too, to tell a partial statement from a quiet
  // month. The recap's own figures only use the month and the one before it.
  const from = goals.length
    ? `${addMonths(month, -SUMMARY_FOCUS_LOOKBACK_MONTHS)}-01`
    : monthDateRange(prevMonth(month)).dateFrom
  const [snapshot, accounts] = await Promise.all([
    getFinancialSnapshot(from, dateTo),
    goals.length ? getAccounts() : Promise.resolve([]),
  ])
  return summaryFromSnapshot(snapshot, month, undefined, { goals, accounts })
}
