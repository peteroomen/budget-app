import { isValidDate } from '@/lib/import/validation'

export type ReceiptItemKind = 'food' | 'household' | 'other' | 'discount'
export type ReceiptSizeUnit = 'g' | 'ml' | 'count'
export type ReceiptReview = 'missing' | 'total' | 'duplicate'

export interface ReceiptItemRead {
  raw_text: string
  name: string
  quantity: number
  size_amount: number | null
  size_unit: ReceiptSizeUnit | null
  amount_cents: number
  kind: ReceiptItemKind
  unsure: boolean
}

export interface ReceiptRead {
  store: string | null
  purchased_on: string | null
  /** What was charged to the card, which is what the bank will show. */
  total_cents: number | null
  card_last4: string | null
  review_reason: ReceiptReview | null
  items: ReceiptItemRead[]
}

const KINDS: ReceiptItemKind[] = ['food', 'household', 'other', 'discount']
const UNITS: ReceiptSizeUnit[] = ['g', 'ml', 'count']
export const MAX_RECEIPT_ITEMS = 300
const MAX_CENTS = 10_000_000

function text(value: unknown, max: number): string | null {
  const trimmed = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return trimmed ? trimmed.slice(0, max) : null
}

/** Dollars to cents, or null if it is not a plain money amount. */
function cents(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const rounded = Math.round(value * 100)
  if (Math.abs(value * 100 - rounded) > 0.001 || Math.abs(rounded) > MAX_CENTS) return null
  return rounded
}

function positive(value: unknown, max: number): number | null {
  return typeof value === 'number' && value > 0 && value <= max ? value : null
}

function parseItem(value: unknown): ReceiptItemRead | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  const raw = text(v.raw_text, 200)
  const amount = cents(v.amount)
  if (!raw || amount === null) return null
  const kind = KINDS.find((k) => k === v.kind) ?? 'other'
  const size = positive(v.size_amount, 1_000_000)
  const unit = UNITS.find((u) => u === v.size_unit) ?? null
  const quantity = positive(v.quantity, 1000)
  return {
    raw_text: raw,
    name: text(v.name, 120) ?? raw.slice(0, 120),
    quantity: quantity ?? 1,
    size_amount: unit ? size : null,
    size_unit: size ? unit : null,
    amount_cents: amount,
    kind,
    unsure: v.unsure === true || quantity === null,
  }
}

/**
 * Some shops print prices without GST and add it at the end. If that explains the total, returns the
 * items with GST in each price. The cents lost to rounding go to the lines that lost the most.
 */
function withGst(items: ReceiptItemRead[], total: number): ReceiptItemRead[] | null {
  const sum = items.reduce((t, item) => t + item.amount_cents, 0)
  if (sum <= 0 || Math.abs(Math.round(sum * 1.15) - total) > 1) return null
  const exact = items.map((item) => (item.amount_cents * total) / sum)
  const cents = exact.map(Math.floor)
  const spare = total - cents.reduce((t, c) => t + c, 0)
  const byLoss = exact.map((e, i) => ({ i, loss: e - cents[i]! })).sort((a, b) => b.loss - a.loss)
  for (const { i } of byLoss.slice(0, spare)) cents[i]! += 1
  return items.map((item, i) => ({ ...item, amount_cents: cents[i]! }))
}

/**
 * Checks Claude's reading. Returns null if it is unusable. The items must add up to the printed
 * purchase total, which catches a missed, repeated or misread line.
 */
export function parseReceiptRead(value: unknown, today: string): ReceiptRead | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Record<string, unknown>
  if (!Array.isArray(v.items) || v.items.length === 0 || v.items.length > MAX_RECEIPT_ITEMS)
    return null
  const items = v.items.map(parseItem)
  const read = items.filter((i): i is ReceiptItemRead => i !== null)
  if (read.length === 0) return null

  const store = text(v.store, 120)
  const date = typeof v.purchased_on === 'string' ? v.purchased_on : ''
  // A receipt cannot be from the future. A wrong year or a swapped day and month often is.
  const purchased = isValidDate(date) && date <= today ? date : null
  const purchaseTotal = cents(v.purchase_total)
  const chargedRaw = cents(v.card_charged) ?? purchaseTotal
  const charged = chargedRaw !== null && chargedRaw > 0 ? chargedRaw : null
  const last4 =
    typeof v.card_last4 === 'string' && /^\d{4}$/.test(v.card_last4) ? v.card_last4 : null

  const sum = read.reduce((total, item) => total + item.amount_cents, 0)
  const complete = read.length === items.length && purchaseTotal !== null
  const grossed = complete && sum !== purchaseTotal ? withGst(read, purchaseTotal) : null
  const addsUp = complete && (sum === purchaseTotal || grossed !== null)
  return {
    store,
    purchased_on: purchased,
    total_cents: charged,
    card_last4: last4,
    review_reason: !store || !purchased || charged === null ? 'missing' : addsUp ? null : 'total',
    items: grossed ?? read,
  }
}
