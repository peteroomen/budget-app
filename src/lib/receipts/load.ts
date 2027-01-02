import type { SupabaseClient } from '@supabase/supabase-js'
import type { ItemHit, ReceiptRow } from './browse'
import type { ReceiptItemRead } from './parse'
import type { ReceiptSummary } from './state'

const SUMMARY =
  'id, status, store, purchased_on, total_cents, card_last4, review_reason, transaction_id, match_source, created_at, read_started_at'

export interface ReceiptTransaction {
  id: string
  date: string
  amount_cents: number
  description: string
  merchant_name: string | null
}

export interface LoadedReceipt extends ReceiptSummary {
  household_id: string
  photo_count: number
  items: (ReceiptItemRead & { id: string })[]
  transaction: ReceiptTransaction | null
  suggestions: ReceiptTransaction[]
}

/** The newest receipts. `db` runs as the user, so household RLS applies. Throws if unavailable. */
export async function loadReceipts(db: SupabaseClient, limit = 100): Promise<ReceiptRow[]> {
  const [{ data, error }, suggested] = await Promise.all([
    db
      .from('receipts')
      .select(`${SUMMARY}, items:receipt_items(count)`)
      .order('created_at', { ascending: false })
      .limit(limit)
      .returns<ReceiptRow[]>(),
    db.rpc('receipts_with_suggestions'),
  ])
  if (error) throw new Error(error.message)
  if (suggested.error) console.error('[receipts] suggestions:', suggested.error.message)
  const choices = new Set((suggested.data ?? []) as string[])
  return (data ?? []).map((r) => ({ ...r, has_suggestions: choices.has(r.id) }))
}

/** Lines whose name or printed text contains the search. */
export async function searchItems(db: SupabaseClient, query: string): Promise<ItemHit[]> {
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const results = await Promise.all(
    ['name', 'raw_text'].map((column) =>
      db
        .from('receipt_items')
        .select('id, receipt_id, name, amount_cents')
        .ilike(column, pattern)
        .limit(500)
        .returns<(ItemHit & { id: string })[]>()
    )
  )
  const hits = new Map<string, ItemHit>()
  for (const { data, error } of results) {
    if (error) throw new Error(error.message)
    for (const { id, ...hit } of data ?? []) hits.set(id, hit)
  }
  return [...hits.values()]
}

/** One receipt with its items and its transaction, or the ones it could belong to. */
export async function loadReceipt(db: SupabaseClient, id: string): Promise<LoadedReceipt | null> {
  const { data: receipt, error } = await db
    .from('receipts')
    .select(`${SUMMARY}, household_id, photo_count`)
    .eq('id', id)
    .maybeSingle<ReceiptSummary & { household_id: string; photo_count: number }>()
  if (error) throw new Error(error.message)
  if (!receipt) return null

  const [items, suggested] = await Promise.all([
    db
      .from('receipt_items')
      .select('*')
      .eq('receipt_id', id)
      .order('position')
      .returns<LoadedReceipt['items']>(),
    receipt.transaction_id
      ? { data: [] }
      : db.rpc('receipt_suggestions', { p_receipt: id }).limit(10),
  ])
  if (items.error) throw new Error(items.error.message)

  const suggestedIds = ((suggested.data ?? []) as { transaction_id: string }[]).map(
    (s) => s.transaction_id
  )
  const ids = receipt.transaction_id ? [receipt.transaction_id] : suggestedIds
  const { data: found } = ids.length
    ? await db
        .from('transactions')
        .select('id, date, amount_cents, description, merchant_name')
        .in('id', ids)
        .returns<ReceiptTransaction[]>()
    : { data: [] }
  const byId = new Map((found ?? []).map((t) => [t.id, t]))
  return {
    ...receipt,
    items: items.data ?? [],
    transaction: receipt.transaction_id ? (byId.get(receipt.transaction_id) ?? null) : null,
    suggestions: suggestedIds.flatMap((s) => byId.get(s) ?? []),
    has_suggestions: suggestedIds.length > 0,
  }
}
