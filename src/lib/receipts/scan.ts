import type { SupabaseClient } from '@supabase/supabase-js'
import { nzDate } from '@/lib/utils/month'
import { parseReceiptRead } from './parse'
import { photoType, type ReceiptPhoto } from './photos'
import { readReceiptPhotos } from './read'

export const RECEIPT_BUCKET = 'receipts'
/** Each reading is a paid request, so a stuck client cannot run up a bill. */
export const DAILY_LIMIT = 40

export type ScanResult =
  | { data: { id: string; status: 'ready' | 'failed' }; error: null }
  | { data: null; error: string }

type Reader = (photos: ReceiptPhoto[]) => Promise<unknown>

export function photoPath(householdId: string, receiptId: string, index: number) {
  return `${householdId}/${receiptId}/${index}.jpg`
}

export function photoPaths(householdId: string, receiptId: string, count: number) {
  return Array.from({ length: count }, (_, i) => photoPath(householdId, receiptId, i))
}

/** Reads the photos into an existing receipt, then files whatever now matches. */
async function readInto(
  db: SupabaseClient,
  id: string,
  attempt: number,
  photos: ReceiptPhoto[],
  reader: Reader
): Promise<ScanResult> {
  try {
    const read = parseReceiptRead(await reader(photos), nzDate())
    if (!read) throw new Error('Receipt reading was not usable')
    const { error } = await db.rpc('save_receipt_read', { p_receipt: id, p_read: read })
    if (error) throw new Error(error.message)
  } catch (error) {
    console.error('[receipts] read:', error instanceof Error ? error.message : error)
    // Another reading may have finished or started meanwhile, so ask what is true now.
    const { data: status } = await db.rpc('fail_receipt_read', { p_receipt: id, p_read: attempt })
    return { data: { id, status: status === 'ready' ? 'ready' : 'failed' }, error: null }
  }
  const { error } = await db.rpc('match_receipts')
  if (error) console.error('[receipts] match:', error.message)
  return { data: { id, status: 'ready' }, error: null }
}

/** `db` must run as the signed-in user, so household RLS applies to every step. */
export async function scanReceipt(
  db: SupabaseClient,
  userId: string,
  photos: ReceiptPhoto[],
  reader: Reader = readReceiptPhotos
): Promise<ScanResult> {
  const { data: householdId, error: householdError } = await db.rpc('get_my_household_id')
  if (householdError || typeof householdId !== 'string')
    return { data: null, error: 'No active household.' }

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const { count, error: countError } = await db
    .from('receipts')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', since)
  if (countError) return { data: null, error: 'Receipts are unavailable. Please retry.' }
  if ((count ?? 0) >= DAILY_LIMIT)
    return { data: null, error: 'That is a lot of receipts for one day. Try again tomorrow.' }

  const id = crypto.randomUUID()
  const { error: insertError } = await db.from('receipts').insert({
    id,
    household_id: householdId,
    created_by: userId,
    photo_count: photos.length,
  })
  if (insertError) return { data: null, error: 'Unable to save the receipt. Please retry.' }

  const bucket = db.storage.from(RECEIPT_BUCKET)
  const uploads = await Promise.all(
    photos.map((photo, i) =>
      bucket.upload(photoPath(householdId, id, i), photo.bytes, { contentType: photo.type })
    )
  )
  if (uploads.some((u) => u.error)) {
    await bucket.remove(photoPaths(householdId, id, photos.length))
    await db.from('receipts').delete().eq('id', id)
    return { data: null, error: 'Unable to save the photos. Please retry.' }
  }
  return readInto(db, id, 1, photos, reader)
}

/** Reads a failed or stuck receipt again from its saved photos. */
export async function rereadReceipt(
  db: SupabaseClient,
  id: string,
  reader: Reader = readReceiptPhotos
): Promise<ScanResult> {
  const { data: receipt } = await db
    .from('receipts')
    .select('household_id, photo_count, status')
    .eq('id', id)
    .maybeSingle()
  if (!receipt) return { data: null, error: 'Receipt not found.' }
  if (receipt.status === 'ready') return { data: { id, status: 'ready' }, error: null }
  const bucket = db.storage.from(RECEIPT_BUCKET)
  const files = await Promise.all(
    photoPaths(receipt.household_id, id, receipt.photo_count).map((path) => bucket.download(path))
  )
  const photos: ReceiptPhoto[] = []
  for (const file of files) {
    const bytes = file.data ? new Uint8Array(await file.data.arrayBuffer()) : null
    const type = bytes && photoType(bytes)
    if (!bytes || !type) return { data: null, error: 'The photos are missing. Scan it again.' }
    photos.push({ bytes, type })
  }
  // One at a time: this refuses while another reading runs, so nothing is paid for twice.
  const { data: attempt, error } = await db.rpc('start_receipt_read', { p_receipt: id })
  if (error) return { data: null, error: 'Unable to read the receipt. Please retry.' }
  if (typeof attempt !== 'number')
    return {
      data: null,
      error: 'It is being read now, or has been tried too often. Wait a few minutes or scan again.',
    }
  return readInto(db, id, attempt, photos, reader)
}
