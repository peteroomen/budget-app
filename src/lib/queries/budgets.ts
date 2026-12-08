import { getFinancialSnapshot } from './financial-snapshot'
import { currentMonth, monthDateRange } from '@/lib/utils/month'
import {
  budgetsWithActuals,
  capTargets,
  type BudgetCapTarget,
  type BudgetWithActual,
} from '@/lib/finance/budget-calc'

export { capTargets } from '@/lib/finance/budget-calc'
export type { BudgetCapTarget, BudgetWithActual } from '@/lib/finance/budget-calc'

/** Standing expense caps compared with signed expense activity, including refunds. */
export async function getBudgetsWithActuals(month: string): Promise<BudgetWithActual[]> {
  const { dateFrom, dateTo } = monthDateRange(month)
  return budgetsWithActuals(await getFinancialSnapshot(dateFrom, dateTo))
}

/**
 * Every category a cap can legitimately be set on (expense categories only), with the cap
 * it currently has.
 *
 * Used in two places, and it matters that both read the same list:
 *  - the chat context injects it so Claude has real category ids to propose against;
 *  - the chat page passes it to the confirmation card, which resolves the display name and
 *    the "currently" figure from it rather than from anything the model said, and refuses
 *    to offer "Apply" for an id that is not in the list.
 */
export async function getBudgetCapTargets(): Promise<BudgetCapTarget[]> {
  // A one-day window keeps the transaction payload empty; categories and caps are global.
  const { dateTo } = monthDateRange(currentMonth())
  const { categories, budgets } = await getFinancialSnapshot(dateTo, dateTo)
  return capTargets(categories, budgets)
}
