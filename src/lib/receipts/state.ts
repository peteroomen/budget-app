import type { ReceiptReview } from './parse'

export interface ReceiptSummary {
  id: string
  status: 'reading' | 'ready' | 'failed'
  store: string | null
  purchased_on: string | null
  total_cents: number | null
  card_last4: string | null
  review_reason: ReceiptReview | null
  transaction_id: string | null
  match_source: 'auto' | 'manual' | null
  created_at: string
  /** When the current reading began. */
  read_started_at: string
  /** A person could file it against something in the bank. */
  has_suggestions?: boolean
}

export type ReceiptState =
  | 'reading'
  | 'failed'
  | 'check'
  | 'filed_auto'
  | 'filed'
  | 'waiting'
  | 'unmatched'

/** Bank transactions usually settle within a week; the matcher looks seven days ahead. */
const WAIT_DAYS = 10
const STUCK_MS = 5 * 60 * 1000

export function receiptState(r: ReceiptSummary, now: Date = new Date()): ReceiptState {
  if (r.status === 'failed') return 'failed'
  // The request that was reading it has long since ended.
  if (r.status === 'reading')
    return now.getTime() - Date.parse(r.read_started_at) > STUCK_MS ? 'failed' : 'reading'
  if (r.transaction_id) return r.match_source === 'auto' ? 'filed_auto' : 'filed'
  if (r.review_reason || r.has_suggestions) return 'check'
  const age = r.purchased_on ? (now.getTime() - Date.parse(r.purchased_on)) / 86_400_000 : 0
  return age > WAIT_DAYS ? 'unmatched' : 'waiting'
}

export const STATE_LABEL: Record<ReceiptState, string> = {
  reading: 'Reading',
  failed: "Couldn't read",
  check: 'Check this',
  filed_auto: 'Filed automatically',
  filed: 'Filed',
  waiting: 'Not in bank yet',
  unmatched: 'No match found',
}

/** Filed, but the reading still has something for a person to look at. */
export function filedWithWarning(r: ReceiptSummary): boolean {
  return r.status === 'ready' && r.transaction_id !== null && r.review_reason !== null
}

export const NEEDS_ATTENTION: ReceiptState[] = ['failed', 'check', 'unmatched']
