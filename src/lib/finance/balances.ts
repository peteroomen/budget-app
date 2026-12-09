/** Balance observations and reconciliation. Pure: no database or clock access. */

export type BalanceSource = 'akahu' | 'manual'

export interface BalancePoint {
  id: string
  account_id: string
  as_of: string
  /** NZ date; the balance is after that day's settled transactions. */
  as_of_date: string
  balance_cents: number
  available_cents: number | null
  source: BalanceSource
  note: string | null
}

export interface BalanceTransaction {
  account_id: string
  date: string
  amount_cents: number
}

export type ReconcileStatus = 'ok' | 'small' | 'gap' | 'waiting'

export interface ReconcileSpan {
  account_id: string
  from: BalancePoint
  to: BalancePoint
  transaction_count: number
  expected_cents: number
  unexplained_cents: number
  status: ReconcileStatus
}

export const RECONCILE_TOLERANCE_CENTS = 100
export const AKAHU_STALE_MS = 36 * 3600000
/** Akahu's ANZ balance is current, but settled transactions arrive about a day later. */
export const FEED_LAG_DAYS = 3

function daysBefore(day: string, days: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10)
}

/** Same NZ day: Akahu wins over a manual entry; otherwise the later date wins. */
function rank(p: BalancePoint): string {
  return `${p.as_of_date}|${p.source === 'akahu' ? 1 : 0}|${p.as_of}`
}

/** One point per NZ day, preferring Akahu, in date order. */
export function dailyAnchors(points: BalancePoint[]): BalancePoint[] {
  const byDay = new Map<string, BalancePoint>()
  for (const p of points) {
    const current = byDay.get(p.as_of_date)
    if (!current || rank(p) > rank(current)) byDay.set(p.as_of_date, p)
  }
  return [...byDay.values()].sort((a, b) => a.as_of_date.localeCompare(b.as_of_date))
}

export function latestBalance(points: BalancePoint[]): BalancePoint | null {
  const anchors = dailyAnchors(points)
  return anchors[anchors.length - 1] ?? null
}

export function isStale(point: BalancePoint, now: number): boolean {
  return point.source === 'akahu' && now - Date.parse(point.as_of) > AKAHU_STALE_MS
}

/**
 * Between consecutive daily anchors, the balance change should equal every non-removed
 * transaction dated after the earlier anchor up to and including the later one. Transfers
 * count: a balance is real cash movement, unlike spending analysis. The caller must pass all
 * of the account's non-removed transactions within the anchors' range.
 *
 * Akahu's `current` is the settled balance (ANZ "Balance"), so it reconciles against settled
 * transactions directly. `available − current` is NOT pending: it includes the overdraft
 * limit ($2,000 on Shared Spending), so it must never widen the tolerance.
 *
 * With `today`, a recent span that ends after the account's newest transaction is 'waiting', not
 * a gap: its transactions have probably not reached the feed yet.
 */
export function reconcile(
  points: BalancePoint[],
  transactions: BalanceTransaction[],
  toleranceCents = RECONCILE_TOLERANCE_CENTS,
  today?: string
): ReconcileSpan[] {
  const spans: ReconcileSpan[] = []
  const accounts = new Set(points.map((p) => p.account_id))
  for (const accountId of accounts) {
    const anchors = dailyAnchors(points.filter((p) => p.account_id === accountId))
    const txs = transactions.filter((t) => t.account_id === accountId)
    const newest = txs.reduce((max, t) => (t.date > max ? t.date : max), '')
    for (let i = 1; i < anchors.length; i++) {
      const from = anchors[i - 1]!
      const to = anchors[i]!
      const inSpan = txs.filter((t) => t.date > from.as_of_date && t.date <= to.as_of_date)
      const expected = from.balance_cents + inSpan.reduce((s, t) => s + t.amount_cents, 0)
      const unexplained = to.balance_cents - expected
      const waiting =
        today !== undefined &&
        to.as_of_date > newest &&
        to.as_of_date >= daysBefore(today, FEED_LAG_DAYS)
      spans.push({
        account_id: accountId,
        from,
        to,
        transaction_count: inSpan.length,
        expected_cents: expected,
        unexplained_cents: unexplained,
        status:
          unexplained === 0
            ? 'ok'
            : Math.abs(unexplained) <= toleranceCents
              ? 'small'
              : waiting
                ? 'waiting'
                : 'gap',
      })
    }
  }
  return spans
}
