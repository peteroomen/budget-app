import Link from 'next/link'
import { getBankSettings } from '@/lib/queries/bank'
import { bankHealth, type HealthItem } from '@/lib/bank/health'

const SETTINGS = '/settings?tab=accounts'

/** Only problems that need the user. Self-resolving states stay on the Accounts settings tab. */
export async function BankFeedBanner() {
  const { links, error, scheduled } = await getBankSettings()
  const items: (HealthItem & { name?: string })[] = links
    .map((link) => ({ ...bankHealth(link), name: link.name }))
    .filter((h) => h.severity === 'action')
  if (error)
    items.unshift({
      title: 'Bank connection status is unavailable',
      detail: 'Totals may be incomplete. Reload the page; if it repeats, check the connection.',
      severity: 'action',
    })
  if (links.length && !scheduled)
    items.unshift({
      title: 'Daily bank imports are off',
      detail: 'Only Sync now updates bank data. Turn on BANK_SYNC_ENABLED in Vercel.',
      severity: 'action',
    })
  if (!items.length) return null
  return (
    <aside
      aria-label="Bank data status"
      className="mb-6 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm"
    >
      <p className="font-medium">Bank data needs you</p>
      <ul className="mt-2 space-y-2 break-words">
        {items.map((item, i) => (
          <li key={i}>
            <span className="font-medium">
              {item.name ? `${item.name}: ` : ''}
              {item.title}.
            </span>{' '}
            {item.detail}{' '}
            {item.fix && item.fix.href !== SETTINGS && (
              <a
                href={item.fix.href}
                className="underline underline-offset-4"
                {...(item.fix.href.startsWith('http')
                  ? { target: '_blank', rel: 'noopener noreferrer' }
                  : {})}
              >
                {item.fix.label}
              </a>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2">Missing transactions can make spending look lower than it is.</p>
      <Link className="mt-2 inline-block underline underline-offset-4" href={SETTINGS}>
        Open bank connections
      </Link>
    </aside>
  )
}
