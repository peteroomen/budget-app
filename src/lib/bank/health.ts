import type { BankLink } from './status'

/** 'info' resolves itself; only 'action' needs the user and reaches the dashboard banner. */
export type Severity = 'ok' | 'info' | 'action'

export interface HealthItem {
  title: string
  detail: string
  severity: Severity
  fix?: { label: string; href: string }
}

const HOUR = 3600000
const SETTINGS = '/settings?tab=accounts'
const AKAHU = 'https://my.akahu.nz'

const ERRORS: Record<string, HealthItem> = {
  reconnect: {
    title: 'Akahu lost access to this account',
    detail: 'ANZ consent expired or was revoked. Reconnect ANZ in Akahu, then select Sync now.',
    severity: 'action',
    fix: { label: 'Open Akahu', href: AKAHU },
  },
  stale: {
    title: 'Akahu has not checked ANZ for 3 days',
    detail:
      'Tide waits for Akahu. If this lasts another day, open Akahu and check the ANZ connection.',
    severity: 'action',
    fix: { label: 'Open Akahu', href: AKAHU },
  },
  overlap: {
    title: 'Bank rows overlap imported statement rows',
    detail:
      'Some bank transactions match more than one statement row, so Tide stopped to avoid duplicates. Check the statement rows for those dates.',
    severity: 'action',
    fix: { label: 'Review transactions', href: '/transactions' },
  },
  invalid_data: {
    title: 'Bank data could not be read',
    detail:
      'Tide kept your existing transactions. Select Sync now; if this repeats, check the logs.',
    severity: 'action',
    fix: { label: 'Sync now', href: SETTINGS },
  },
  changed: {
    title: 'Akahu updated during the import',
    detail: 'Tide restarts the import on the next sync. Nothing to do.',
    severity: 'info',
  },
  unavailable: {
    title: 'The last sync was interrupted',
    detail: 'Tide kept your existing transactions and retries on the next sync.',
    severity: 'info',
  },
}

export function bankHealth(link: BankLink, now = Date.now()): HealthItem {
  if (!link.enabled)
    return {
      title: 'Paused',
      detail: 'No new bank transactions import until you resume this connection.',
      severity: 'action',
      fix: { label: 'Resume in Settings', href: SETTINGS },
    }
  if (link.error_code) return ERRORS[link.error_code] ?? ERRORS.unavailable!
  if (!link.last_recent_date)
    return {
      title: 'Waiting for the first import',
      detail: 'Select Sync now to import the first transactions.',
      severity: 'action',
      fix: { label: 'Sync now', href: SETTINGS },
    }
  if (link.sync_pending)
    return {
      title: 'Import in progress',
      detail: 'Some transactions are still importing. The next sync finishes it.',
      severity: 'info',
    }
  const age = link.recent_refreshed_at ? now - Date.parse(link.recent_refreshed_at) : Infinity
  if (age > 72 * HOUR)
    return {
      title: 'Bank data is more than 3 days old',
      detail:
        'Akahu has not sent new ANZ data. Spending can look lower than it is. Check the ANZ connection in Akahu.',
      severity: 'action',
      fix: { label: 'Open Akahu', href: AKAHU },
    }
  if (age > 36 * HOUR)
    return {
      title: 'Bank data is more than 36 hours old',
      detail: 'Akahu usually checks ANZ once a day, so this normally clears by the next day.',
      severity: 'info',
    }
  return {
    title: 'Connected',
    detail: 'Cleared transactions import every morning. Card purchases appear after they clear.',
    severity: 'ok',
  }
}
