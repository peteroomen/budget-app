import { nzDate } from '@/lib/utils/month'
import { filedWithWarning, NEEDS_ATTENTION, receiptState, type ReceiptSummary } from './state'

export interface ReceiptRow extends ReceiptSummary {
  items: { count: number }[]
}

export interface ItemHit {
  receipt_id: string
  name: string
  amount_cents: number
}

export function needsYou(r: ReceiptSummary): boolean {
  return filedWithWarning(r) || NEEDS_ATTENTION.includes(receiptState(r))
}

/** The date on the receipt, or the day it was added. */
export function receiptDay(r: ReceiptSummary): string {
  return r.purchased_on ?? nzDate(new Date(r.created_at))
}

export interface ReceiptMonth {
  month: string
  totalCents: number
  receipts: ReceiptRow[]
}

/** Newest first. A receipt that may be a second copy is listed, but not added to the total. */
export function byMonth(receipts: ReceiptRow[]): ReceiptMonth[] {
  const months = new Map<string, ReceiptMonth>()
  const sorted = [...receipts].sort(
    (a, b) => receiptDay(b).localeCompare(receiptDay(a)) || b.created_at.localeCompare(a.created_at)
  )
  for (const receipt of sorted) {
    const month = receiptDay(receipt).slice(0, 7)
    const group = months.get(month) ?? { month, totalCents: 0, receipts: [] }
    group.receipts.push(receipt)
    if (receipt.review_reason !== 'duplicate') group.totalCents += receipt.total_cents ?? 0
    months.set(month, group)
  }
  return [...months.values()]
}

/** Receipts from a shop, or with an item, that matches the search. */
export function searchReceipts(receipts: ReceiptRow[], hits: ItemHit[], query: string) {
  const text = query.trim().toLowerCase()
  const found = new Set(hits.map((h) => h.receipt_id))
  return receipts.filter((r) => found.has(r.id) || r.store?.toLowerCase().includes(text))
}
