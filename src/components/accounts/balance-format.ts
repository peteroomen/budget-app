const nzd = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' })

export function formatCents(cents: number): string {
  return nzd.format(cents / 100)
}

export function formatNzDay(date: string): string {
  return new Intl.DateTimeFormat('en-NZ', { timeZone: 'UTC', dateStyle: 'medium' }).format(
    new Date(`${date}T00:00:00Z`)
  )
}

export function formatNzTime(instant: string): string {
  return new Intl.DateTimeFormat('en-NZ', {
    timeZone: 'Pacific/Auckland',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(instant))
}
