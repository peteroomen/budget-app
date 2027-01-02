import { addDays } from '@/lib/bank/akahu'
import type { ItemHit, ReceiptRow } from '@/lib/receipts/browse'
import { loadReceipt, loadReceipts, searchItems, type LoadedReceipt } from '@/lib/receipts/load'
import { photoPaths, RECEIPT_BUCKET } from '@/lib/receipts/scan'
import { createClient } from '@/lib/supabase/server'
import { monthDateRange } from '@/lib/utils/month'

export type { ReceiptTransaction } from '@/lib/receipts/load'

export interface ReceiptDetail extends LoadedReceipt {
  photoUrls: string[]
}

export async function getReceipts(
  query: string
): Promise<{ data: { receipts: ReceiptRow[]; hits: ItemHit[] }; error: string | null }> {
  try {
    const supabase = await createClient()
    const [receipts, hits] = await Promise.all([
      loadReceipts(supabase, 1000),
      query ? searchItems(supabase, query) : [],
    ])
    return { data: { receipts, hits }, error: null }
  } catch (error) {
    console.error('getReceipts:', error instanceof Error ? error.message : error)
    return { data: { receipts: [], hits: [] }, error: 'Receipts are unavailable right now.' }
  }
}

export async function getReceipt(id: string): Promise<ReceiptDetail | null> {
  const supabase = await createClient()
  const receipt = await loadReceipt(supabase, id)
  if (!receipt) return null
  // One added from a chat has no photos.
  if (receipt.photo_count === 0) return { ...receipt, photoUrls: [] }
  const { data: signed } = await supabase.storage
    .from(RECEIPT_BUCKET)
    .createSignedUrls(photoPaths(receipt.household_id, id, receipt.photo_count), 3600)
  return {
    ...receipt,
    photoUrls: (signed ?? []).flatMap((s) => (s.signedUrl ? [s.signedUrl] : [])),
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
