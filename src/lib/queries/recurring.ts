import { getFinancialSnapshot } from './financial-snapshot'
import { fixedCostsSummary, type FixedCostsSummary } from '@/lib/finance/recurring-calc'
import { monthDateRange } from '@/lib/utils/month'

export type { FixedCostsSummary } from '@/lib/finance/recurring-calc'

export async function getFixedCostsSummary(month: string): Promise<FixedCostsSummary> {
  const { dateFrom, dateTo } = monthDateRange(month)
  return fixedCostsSummary((await getFinancialSnapshot(dateFrom, dateTo)).transactions)
}
