/** Date ranges with no transactions. Pure: no database or clock access. */

export interface MissingRange {
  from: string
  to: string
  days: number
}

/** Holidays and quiet weekends leave up to about 4 empty days on a busy account. */
export const MISSING_RANGE_DAYS = 7

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
}

/**
 * Runs of at least `minDays` days with no transactions between the account's first and last
 * transaction in the window. Dates after the last transaction are left to the feed freshness
 * check, so a normal feed lag never shows here.
 */
export function missingRanges(dates: string[], minDays = MISSING_RANGE_DAYS): MissingRange[] {
  const days = [...new Set(dates)].sort()
  const ranges: MissingRange[] = []
  for (let i = 1; i < days.length; i++) {
    const from = addDays(days[i - 1]!, 1)
    const to = addDays(days[i]!, -1)
    const length =
      Math.round(
        (Date.parse(`${days[i]}T00:00:00Z`) - Date.parse(`${days[i - 1]}T00:00:00Z`)) / 86400000
      ) - 1
    if (length >= minDays) ranges.push({ from, to, days: length })
  }
  return ranges
}
