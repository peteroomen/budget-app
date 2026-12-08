import type { SupabaseClient } from '@supabase/supabase-js'
import type { BankLink } from '@/lib/bank/status'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { Budget, Category, Household } from '@/types'

export interface FinancialTransaction {
  id: string
  account_id: string
  date: string
  amount_cents: number
  merchant_name: string | null
  description: string
  notes: string | null
  category_id: string | null
  is_recurring: boolean
  category: Pick<Category, 'name' | 'color' | 'type'> | null
}

export interface FinancialSnapshot {
  bankLinks?: BankLink[]
  transactions: FinancialTransaction[]
  categories: Category[]
  budgets: Budget[]
  household: Household
}

/**
 * One database snapshot for whichever client is given; RLS decides the household. The JSON
 * aggregation is not capped by PostgREST's row limit.
 */
export async function snapshotWith(
  client: SupabaseClient,
  from: string,
  to: string
): Promise<FinancialSnapshot> {
  const { data, error } = await client.rpc('financial_snapshot', { p_from: from, p_to: to })
  if (error || !data) throw new Error('Financial data is unavailable. Please retry.')
  return data as FinancialSnapshot
}

/** The signed-in browser session's snapshot, cached per render request. */
export const getFinancialSnapshot = cache(
  async (from: string, to: string): Promise<FinancialSnapshot> =>
    snapshotWith(await createClient(), from, to)
)
