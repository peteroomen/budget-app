type Row = { date: string; amount_cents: number; description: string }
const key = (row: Row) => JSON.stringify([row.date, row.amount_cents])

/**
 * Multiset difference on (date, amount): repeated purchases within one statement remain
 * distinct. Description is deliberately ignored: ANZ words the same transaction differently
 * in CSV exports and statement PDFs, so matching on it re-imported overlapping months.
 */
export function selectNewOccurrences<T extends Row>(incoming: T[], existing: Row[]): T[] {
  const counts = new Map<string, number>()
  for (const row of existing) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1)
  return incoming.filter((row) => {
    const k = key(row)
    const remaining = counts.get(k) ?? 0
    if (remaining === 0) return true
    counts.set(k, remaining - 1)
    return false
  })
}
