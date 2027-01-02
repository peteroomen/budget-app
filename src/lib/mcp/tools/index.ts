import { getBudgetVsActual, listCategories } from './budget'
import { setBudgetCap } from './budget-cap'
import { getCategoryDetail, getMerchantHistory } from './category'
import { getDataCoverage } from './coverage-tool'
import { getAccountActivity, getRecurringPayments, searchTransactions } from './activity'
import { getFinancialOverview, getSpendingByCategory } from './overview'
import { correctReceipt, fileReceipt, getReceipts, saveReceipt } from './receipts'
import { setTransactionCategories, setTransactionNote } from './transactions'
import type { ToolDef } from './types'

/** Names must match the allowlist in log_mcp_call (migration 20270104000000). */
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
  getReceipts,
  saveReceipt,
  fileReceipt,
  setBudgetCap,
  setTransactionCategories,
  setTransactionNote,
  correctReceipt,
] as unknown as ToolDef[]
