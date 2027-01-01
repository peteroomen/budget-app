const nzd = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' })

export function money(cents: number | null): string {
  return cents === null ? '—' : nzd.format(cents / 100)
}

/** "Fri, 1 Jan" from a YYYY-MM-DD date, without a timezone shift. */
export function day(date: string | null): string {
  return date
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-NZ', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : 'No date'
}
