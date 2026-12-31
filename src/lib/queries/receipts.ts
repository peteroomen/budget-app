import { addDays } from '@/lib/bank/akahu'
import { monthDateRange } from '@/lib/utils/month'
import { createClient } from '@/lib/supabase/server'
import { photoPaths, RECEIPT_BUCKET } from '@/lib/receipts/scan'
import type { ReceiptItemRead } from '@/lib/receipts/parse'
import type { ReceiptSummary } from '@/lib/receipts/state'

const SUMMARY =
  'id, status, store, purchased_on, total_cents, card_last4, review_reason, transaction_id, match_source, created_at, read_started_at'

export interface ReceiptTransaction {
  id: string
  date: string
  amount_cents: number
  description: string
  merchant_name: string | null
}

export interface ReceiptDetail extends ReceiptSummary {
  items: (ReceiptItemRead & { id: string })[]
  photoUrls: string[]
  transaction: ReceiptTransaction | null
  suggestions: ReceiptTransaction[]
}

export async function getReceipts(): Promise<{ data: ReceiptSummary[]; error: string | null }> {
  const supabase = await createClient()
  const [{ data, error }, suggested] = await Promise.all([
    supabase
      .from('receipts')
      .select(SUMMARY)
      .order('created_at', { ascending: false })
      .limit(100)
      .returns<ReceiptSummary[]>(),
    supabase.rpc('receipts_with_suggestions'),
  ])
  if (error) console.error('getReceipts:', error.message)
  if (suggested.error) console.error('getReceipts suggestions:', suggested.error.message)
  const choices = new Set((suggested.data ?? []) as string[])
  return {
    data: (data ?? []).map((r) => ({ ...r, has_suggestions: choices.has(r.id) })),
    error: error ? 'Receipts are unavailable right now.' : null,
  }
}

export async function getReceipt(id: string): Promise<ReceiptDetail | null> {
  const supabase = await createClient()
  const { data: receipt, error } = await supabase
    .from('receipts')
    .select(`${SUMMARY}, household_id, photo_count`)
    .eq('id', id)
    .maybeSingle<ReceiptSummary & { household_id: string; photo_count: number }>()
  if (error) throw new Error('Receipt unavailable')
  if (!receipt) return null

  const paths = photoPaths(receipt.household_id, id, receipt.photo_count)
  const [items, signed, suggested] = await Promise.all([
    supabase
      .from('receipt_items')
      .select('*')
      .eq('receipt_id', id)
      .order('position')
      .returns<ReceiptDetail['items']>(),
    supabase.storage.from(RECEIPT_BUCKET).createSignedUrls(paths, 3600),
    receipt.transaction_id
      ? { data: [] }
      : supabase.rpc('receipt_suggestions', { p_receipt: id }).limit(10),
  ])
  if (items.error) throw new Error('Receipt unavailable')

  const suggestedIds = ((suggested.data ?? []) as { transaction_id: string }[]).map(
    (s) => s.transaction_id
  )
  const ids = receipt.transaction_id ? [receipt.transaction_id] : suggestedIds
  const { data: found } = ids.length
    ? await supabase
        .from('transactions')
        .select('id, date, amount_cents, description, merchant_name')
        .in('id', ids)
        .returns<ReceiptTransaction[]>()
    : { data: [] }
  const byId = new Map((found ?? []).map((t) => [t.id, t]))
  return {
    ...receipt,
    items: items.data ?? [],
    photoUrls: (signed.data ?? []).flatMap((s) => (s.signedUrl ? [s.signedUrl] : [])),
    transaction: receipt.transaction_id ? (byId.get(receipt.transaction_id) ?? null) : null,
    suggestions: suggestedIds.flatMap((s) => byId.get(s) ?? []),
    has_suggestions: suggestedIds.length > 0,
  }
}

/** Transaction id to receipt id. Best effort: the transactions page works without it. */
export async function getReceiptLinks(month: string): Promise<Record<string, string>> {
  const supabase = await createClient()
  const { dateFrom, dateTo } = monthDateRange(month)
  const { data, error } = await supabase
    .from('receipts')
    .select('id, transaction_id')
    .not('transaction_id', 'is', null)
    .gte('purchased_on', addDays(dateFrom, -45))
    .lte('purchased_on', addDays(dateTo, 45))
  if (error) console.error('getReceiptLinks:', error.message)
  return Object.fromEntries((data ?? []).map((r) => [r.transaction_id as string, r.id as string]))
}
