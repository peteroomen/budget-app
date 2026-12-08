import { expenseCents } from '@/lib/finance/amounts'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import type { Category, Budget } from '@/types'

export interface BudgetWithActual {
  category: Category
  budget: Budget | null
  actual_cents: number
}

/**
 * Standing expense caps compared with signed expense activity, including refunds. The
 * snapshot must cover exactly the month being compared.
 */
export function budgetsWithActuals(
  snapshot: Pick<FinancialSnapshot, 'categories' | 'budgets' | 'transactions'>
): BudgetWithActual[] {
  const { categories, budgets, transactions } = snapshot
  const budgetMap = new Map(budgets.map((b) => [b.category_id, b]))
  const actualMap = new Map<string, number>()
  for (const row of transactions) {
    if (!row.category_id) continue
    actualMap.set(
      row.category_id,
      (actualMap.get(row.category_id) ?? 0) + expenseCents(row.amount_cents, row.category?.type)
    )
  }
  return categories
    .filter((c) => c.type === 'expense')
    .map((category) => ({
      category,
      budget: budgetMap.get(category.id) ?? null,
      actual_cents: actualMap.get(category.id) ?? 0,
    }))
}

/** A category a budget cap can be set on, plus its current standing cap. */
export interface BudgetCapTarget {
  id: string
  name: string
  capCents: number | null
}

/** Expense categories with their standing caps, from one snapshot. */
export function capTargets(
  categories: Pick<Category, 'id' | 'name' | 'type'>[],
  budgets: Pick<Budget, 'category_id' | 'amount_cents'>[]
): BudgetCapTarget[] {
  const capMap = new Map(budgets.map((b) => [b.category_id, b.amount_cents]))
  return categories
    .filter((c) => c.type === 'expense')
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.name, capCents: capMap.get(c.id) ?? null }))
}
