import { getFinancialSnapshot } from './financial-snapshot'
import { dashboardFromSnapshot, type DashboardData } from '@/lib/finance/dashboard-calc'
import { monthDateRange } from '@/lib/utils/month'

export type {
  CategorySpend,
  DashboardData,
  DashboardSummary,
  MerchantSpend,
} from '@/lib/finance/dashboard-calc'

export async function getDashboardData(month: string): Promise<DashboardData> {
  const { dateFrom, dateTo } = monthDateRange(month)
  return dashboardFromSnapshot(await getFinancialSnapshot(dateFrom, dateTo), month)
}
