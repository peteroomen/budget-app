'use server'

import { revalidatePath } from 'next/cache'
import { isValidDate, parseMoney } from '@/lib/import/validation'
import { photosFromForm } from '@/lib/receipts/photos'
import {
  photoPaths,
  RECEIPT_BUCKET,
  rereadReceipt,
  scanReceipt,
  type ScanResult,
} from '@/lib/receipts/scan'
import { createClient } from '@/lib/supabase/server'

type ActionResult = { error: string | null }
const UUID = /^[0-9a-f-]{36}$/i
const SIGNED_OUT = 'Please sign in again.'

async function session() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user ? { supabase, userId: user.id } : null
}

function refresh() {
  revalidatePath('/receipts', 'layout')
  revalidatePath('/transactions')
}

export async function scanReceiptPhotos(form: FormData): Promise<ScanResult> {
  const s = await session()
  if (!s) return { data: null, error: SIGNED_OUT }
  const input = await photosFromForm(form)
  if ('error' in input) return { data: null, error: input.error }
  const result = await scanReceipt(s.supabase, s.userId, input.photos)
  refresh()
  return result
}

export async function readReceiptAgain(id: string): Promise<ScanResult> {
  const s = await session()
  if (!s) return { data: null, error: SIGNED_OUT }
  if (!UUID.test(id)) return { data: null, error: 'Receipt not found.' }
  const result = await rereadReceipt(s.supabase, id)
  refresh()
  return result
}

/** Files a receipt against a transaction, or undoes that when `transactionId` is null. */
export async function linkReceipt(id: string, transactionId: string | null): Promise<ActionResult> {
  const s = await session()
  if (!s) return { error: SIGNED_OUT }
  const { error } = await s.supabase.rpc('link_receipt', {
    p_receipt: id,
    p_transaction: transactionId,
  })
  if (error)
    return {
      error: error.message.includes('already has a receipt')
        ? 'That transaction already has a receipt.'
        : 'Unable to update the receipt. Please retry.',
    }
  refresh()
  return { error: null }
}

export async function confirmReceipt(
  id: string,
  input: { store: string; date: string; total: string }
): Promise<ActionResult> {
  const s = await session()
  if (!s) return { error: SIGNED_OUT }
  const store = input.store.trim().slice(0, 120)
  const total = parseMoney(input.total.replace('$', ''))
  if (!store) return { error: 'Enter the store.' }
  if (!isValidDate(input.date)) return { error: 'Enter the date.' }
  if (!total || total <= 0) return { error: 'Enter the amount paid, for example 42.50.' }
  const { error } = await s.supabase.rpc('confirm_receipt', {
    p_receipt: id,
    p_store: store,
    p_date: input.date,
    p_total: total,
  })
  if (error) return { error: 'Unable to save. Please retry.' }
  const { error: matchError } = await s.supabase.rpc('match_receipts')
  if (matchError) console.error('[receipts] match:', matchError.message)
  refresh()
  return { error: null }
}

export async function deleteReceipt(id: string): Promise<ActionResult> {
  const s = await session()
  if (!s) return { error: SIGNED_OUT }
  const { data: receipt, error } = await s.supabase
    .from('receipts')
    .delete()
    .eq('id', id)
    .select('household_id, photo_count')
    .maybeSingle()
  if (error || !receipt) return { error: 'Unable to delete the receipt. Please retry.' }
  const { error: photoError } = receipt.photo_count
    ? await s.supabase.storage
        .from(RECEIPT_BUCKET)
        .remove(photoPaths(receipt.household_id, id, receipt.photo_count))
    : { error: null }
  if (photoError) console.error('[receipts] photo delete:', photoError.message)
  refresh()
  return { error: null }
}
