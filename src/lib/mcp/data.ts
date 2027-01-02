import type { SupabaseClient } from '@supabase/supabase-js'
import { snapshotWith, type FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import { readAll } from '@/lib/queries/all-rows'
import type { BalancePoint } from '@/lib/finance/balances'
import { loadReceipt, loadReceipts, type LoadedReceipt } from '@/lib/receipts/load'
import type { ReceiptRead } from '@/lib/receipts/parse'
import type { ReceiptSummary } from '@/lib/receipts/state'
import type { Account, FocusGoal } from '@/types'
import { money, ToolError } from './common'

export interface ImportRecord {
  account_id: string | null
  imported_at: string
  file_type: string
  imported_count: number
}

export type AddOutcome = 'saved' | 'already_saved' | 'possible_duplicate'

export interface CategoryChange {
  transaction_id: string
  category_id: string
  /** Refused if the transaction no longer has this category. */
  expected_category_id: string | null
  /** Also saves the rule for future transactions from this shop. */
  remember: boolean
}

interface Recategorised {
  shop: string
  old_category_id: string | null
  new_category_id: string
}
export interface CategoryChangesDone {
  transactions: (Recategorised & { transaction_id: string })[]
  rules: Recategorised[]
}

export interface LineCorrection {
  line_id: string
  old_name: string
  old_amount_cents: number
  name: string
  amount_cents: number
}

/** Everything the tools read, and the few changes an app can make. Injected so tools are tested without a database. */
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
  receipts(limit: number): Promise<ReceiptSummary[]>
  receipt(id: string): Promise<LoadedReceipt | null>
  /** `different` means a person said it is not the similar receipt that is already saved. */
  addReceipt(read: ReceiptRead, different: boolean): Promise<{ id: string; outcome: AddOutcome }>
  /** A null transaction undoes the match. */
  linkReceipt(id: string, transactionId: string | null): Promise<void>
  /** Refused if the cap is no longer `expected` (null for no cap). */
  setBudgetCap(categoryId: string, cents: number, expected: number | null): Promise<void>
  /** Category id by merchant name, for every shop that Tide remembers. */
  shopRules(): Promise<Map<string, string>>
  setCategories(changes: CategoryChange[]): Promise<CategoryChangesDone>
  /** Refused if the note is no longer `expected` (null for no note). */
  setNote(transactionId: string, note: string, expected: string | null): Promise<void>
  correctReceipt(id: string, lines: LineCorrection[]): Promise<void>
}

/** Receipts are off for every app until a person turns them on (ADR 013). */
function checkReceiptAccess(error: { message: string } | null) {
  if (error?.message.includes('Receipts are not turned on'))
    throw new ToolError(
      'not_allowed',
      'Receipts from Claude are off. The person can turn it on in Tide: Settings, Household, "Receipts from Claude".'
    )
}

function checkTransactionError(error: { message: string } | null) {
  if (!error) return
  const { message } = error
  if (message.includes('Transactions are not turned on'))
    throw new ToolError(
      'not_allowed',
      'Changing transactions from Claude is off. The person can turn it on in Tide: Settings, Household, "Transactions from Claude".'
    )
  const refused = message.match(
    /(The category has changed|No shop name to remember|Two categories for one shop): ([0-9a-f-]{36})/
  )
  if (refused)
    throw new ToolError(
      'invalid_input',
      `Nothing was changed. ${refused[1]}. Check this transaction.`,
      { transaction_id: refused[2] }
    )
  if (message.includes('The note has changed'))
    throw new ToolError('invalid_input', 'Not changed: that is not the note it has now. Check it.')
  if (message.includes('Each transaction once'))
    throw new ToolError('invalid_input', 'Nothing was changed. Send each transaction once.')
  const missing = message.match(/(Transaction|Category) not found/)
  if (missing) throw new ToolError('not_found', `Nothing was changed. ${missing[0]}.`)
  unavailable()
}

function unavailable(): never {
  throw new ToolError('unavailable', 'Tide data is unavailable. Please retry.')
}

/**
 * Access as the token's user. RLS scopes every query to the active household, and the database
 * refuses every write except the connector functions (ADR 010, 013, 014 and 015).
 */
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
    receipts: (limit) => loadReceipts(db, limit).catch(unavailable),
    receipt: (id) => loadReceipt(db, id).catch(unavailable),
    async addReceipt(read, different) {
      const { data, error } = await db
        .rpc('connector_add_receipt', { p_read: read, p_different: different })
        .single<{ receipt_id: string; outcome: AddOutcome }>()
      checkReceiptAccess(error)
      if (error?.message.includes('Too many receipts'))
        throw new ToolError('invalid_input', 'Tide takes 40 receipts a day. Try again tomorrow.')
      if (error || !data) unavailable()
      return { id: data.receipt_id, outcome: data.outcome }
    },
    async linkReceipt(id, transactionId) {
      const { error } = await db.rpc('connector_link_receipt', {
        p_receipt: id,
        p_transaction: transactionId,
      })
      checkReceiptAccess(error)
      const known = error?.message.match(
        /(Receipt|Transaction) not found|That transaction already has a receipt/
      )
      if (known) throw new ToolError('not_found', known[0])
      if (error) unavailable()
    },
    async setBudgetCap(categoryId, cents, expected) {
      const { error } = await db.rpc('connector_set_budget_cap', {
        p_category: categoryId,
        p_cents: cents,
        p_expected: expected,
      })
      if (error?.message.includes('Budget caps are not turned on'))
        throw new ToolError(
          'not_allowed',
          'Setting budget caps from Claude is off. The person can turn it on in Tide: Settings, Household, "Budget caps from Claude".'
        )
      if (error?.message.includes('The cap has changed'))
        throw new ToolError('invalid_input', 'Not changed: the cap changed a moment ago. Check it.')
      if (error) unavailable()
    },
    async shopRules() {
      try {
        const rows = await readAll<{ merchant_name: string; category_id: string }>((from, to) =>
          db
            .from('merchant_category_map')
            .select('merchant_name, category_id')
            .order('id')
            .range(from, to)
        )
        return new Map(rows.map((r) => [r.merchant_name, r.category_id]))
      } catch {
        unavailable()
      }
    },
    async setCategories(changes) {
      const { data, error } = await db.rpc('connector_set_categories', { p_changes: changes })
      checkTransactionError(error)
      return data as CategoryChangesDone
    },
    async setNote(transactionId, note, expected) {
      const { error } = await db.rpc('connector_set_note', {
        p_transaction: transactionId,
        p_note: note,
        p_expected: expected,
      })
      checkTransactionError(error)
    },
    async correctReceipt(id, lines) {
      const { error } = await db.rpc('connector_correct_receipt', {
        p_receipt: id,
        p_lines: lines,
      })
      checkReceiptAccess(error)
      if (error?.message.includes('Receipt not found'))
        throw new ToolError('not_found', 'No receipt with that id')
      if (error?.message.includes('The receipt has changed'))
        throw new ToolError(
          'invalid_input',
          'Nothing was changed: a line is not as you described it. Call get_receipts again.'
        )
      const sum = error?.message.match(/The lines do not add up: (-?\d+)/)
      if (sum)
        throw new ToolError(
          'invalid_input',
          `Nothing was changed: the lines would add up to ${money(Number(sum[1]))}, which is not the receipt total. Never change a price only to make it fit. Check the prices with the person. If a gift card or cash paid part, they can correct it in the Tide app.`
        )
      if (error) unavailable()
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
