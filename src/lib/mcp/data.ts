import type { SupabaseClient } from '@supabase/supabase-js'
import { snapshotWith, type FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import { readAll } from '@/lib/queries/all-rows'
import type { BalancePoint } from '@/lib/finance/balances'
import type { Account, FocusGoal } from '@/types'
import { ToolError } from './common'

export interface ImportRecord {
  account_id: string | null
  imported_at: string
  file_type: string
  imported_count: number
}

/** Everything the tools read. Injected so tools are tested without a database. */
export interface McpData {
  snapshot(from: string, to: string): Promise<FinancialSnapshot>
  accounts(): Promise<Account[]>
  imports(): Promise<ImportRecord[]>
  balances(): Promise<BalancePoint[]>
  archivedCaps(month: string): Promise<Map<string, number>>
  /** Date of the household's earliest non-removed transaction, or null. */
  dataStart(): Promise<string | null>
  /** Every focus goal row (active, ended and upcoming), oldest first. */
  focusGoals(): Promise<FocusGoal[]>
}

function unavailable(): never {
  throw new ToolError('unavailable', 'Tide data is unavailable. Please retry.')
}

/** Read-only access as the token's user. RLS scopes every query to the active household. */
export function supabaseData(db: SupabaseClient): McpData {
  let firstDate: Promise<string | null> | null = null
  return {
    dataStart() {
      firstDate ??= (async () => {
        const { data, error } = await db
          .from('transactions')
          .select('date')
          .is('bank_removed_at', null)
          .order('date', { ascending: true })
          .limit(1)
        if (error || !data) unavailable()
        return (data[0] as { date: string } | undefined)?.date ?? null
      })()
      return firstDate
    },
    async snapshot(from, to) {
      try {
        return await snapshotWith(db, from, to)
      } catch {
        unavailable()
      }
    },
    async accounts() {
      const { data, error } = await db.from('accounts').select('*').order('created_at').order('id')
      if (error || !data) unavailable()
      return data as Account[]
    },
    async imports() {
      const { data, error } = await db
        .from('import_history')
        .select('account_id, imported_at, file_type, imported_count')
        .order('imported_at', { ascending: false })
        .limit(500)
      if (error || !data) unavailable()
      return data as ImportRecord[]
    },
    async balances() {
      try {
        return await readAll<BalancePoint>((from, to) =>
          db
            .from('account_balances')
            .select(
              'id, account_id, as_of, as_of_date, balance_cents, available_cents, source, note'
            )
            .order('as_of_date', { ascending: false })
            .order('id')
            .range(from, to)
        )
      } catch {
        unavailable()
      }
    },
    async focusGoals() {
      try {
        return await readAll<FocusGoal>((from, to) =>
          db
            .from('focus_goals')
            .select('*')
            .order('started_on', { ascending: true })
            .order('created_at', { ascending: true })
            .order('id')
            .range(from, to)
        )
      } catch {
        unavailable()
      }
    },
    async archivedCaps(month) {
      const { data, error } = await db.rpc('archived_budget_caps', { p_month: month })
      if (error || !data) unavailable()
      return new Map(
        (data as { category_id: string; amount_cents: number }[]).map((r) => [
          r.category_id,
          r.amount_cents,
        ])
      )
    },
  }
}
