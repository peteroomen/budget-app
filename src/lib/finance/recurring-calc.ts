import { expenseCents } from '@/lib/finance/amounts'
import type { FinancialTransaction } from '@/lib/queries/financial-snapshot'

export interface FixedCostsSummary {
  total_cents: number
  merchant_count: number
}

/** Recurring expense activity in the given rows; transfers and income are excluded. */
export function fixedCostsSummary(
  transactions: Pick<
    FinancialTransaction,
    'is_recurring' | 'amount_cents' | 'category' | 'merchant_name' | 'description'
  >[]
): FixedCostsSummary {
  const rows = transactions.filter(
    (t) => t.is_recurring && expenseCents(t.amount_cents, t.category?.type) !== 0
  )
  return {
    total_cents: rows.reduce((sum, r) => sum + expenseCents(r.amount_cents, r.category?.type), 0),
    merchant_count: new Set(rows.map((r) => r.merchant_name ?? r.description)).size,
  }
}
