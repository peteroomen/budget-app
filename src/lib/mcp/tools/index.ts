import { getBudgetVsActual, listCategories } from './budget'
import { getCategoryDetail, getMerchantHistory } from './category'
import { getDataCoverage } from './coverage-tool'
import { getAccountActivity, getRecurringPayments, searchTransactions } from './activity'
import { getFinancialOverview, getSpendingByCategory } from './overview'
import type { ToolDef } from './types'

/** Names must match the allowlist in log_mcp_call (migration 20261208000001). */
export const TOOLS = [
  getDataCoverage,
  getFinancialOverview,
  getSpendingByCategory,
  getBudgetVsActual,
  getCategoryDetail,
  getMerchantHistory,
  searchTransactions,
  getAccountActivity,
  getRecurringPayments,
  listCategories,
] as unknown as ToolDef[]
