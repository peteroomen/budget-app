import { getFinancialSnapshot } from './financial-snapshot'
import { monthDateRange, prevMonth } from '@/lib/utils/month'
import { summaryFromSnapshot } from '@/lib/finance/summary-calc'

export type {
  CategorySummaryRow,
  MerchantSummaryRow,
  NotedTransactionRow,
  SummaryContext,
} from '@/lib/finance/summary-calc'
export { buildSummaryPrompt } from '@/lib/finance/summary-calc'

export async function getSummaryContext(month: string) {
  const { dateTo } = monthDateRange(month)
  const { dateFrom: priorFrom } = monthDateRange(prevMonth(month))
  const snapshot = await getFinancialSnapshot(priorFrom, dateTo)
  return summaryFromSnapshot(snapshot, month)
}
