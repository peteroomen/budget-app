import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { bankHealth } from '@/lib/bank/health'
import { getBankSettings } from '@/lib/queries/bank'
import { getDataHealth } from '@/lib/queries/data-health'
import type { AccountBalanceOverview } from '@/lib/queries/balances'
import { formatNzDay } from '@/components/accounts/balance-format'
import { HowBankDataWorks } from '@/components/bank/HowBankDataWorks'
import type { Account } from '@/types'
import { CoverageStrip } from './CoverageStrip'

const VARIANT = { ok: 'accent', info: 'outline', action: 'danger' } as const

/** Per account: feed status, month coverage, missing dates and balance checks, each with a fix. */
export async function DataHealth({
  accounts,
  balances,
  today,
}: {
  accounts: Account[]
  balances: Record<string, AccountBalanceOverview> | null
  today: string
}) {
  const [{ links }, health] = await Promise.all([
    getBankSettings(),
    getDataHealth(accounts, today).catch((error: unknown) => {
      console.error('[data-health]', error instanceof Error ? error.message : error)
      return null
    }),
  ])
  return (
    <section aria-labelledby="health-heading" className="space-y-4 rounded-xl border p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="health-heading" className="font-display text-xl">
            Data health
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            What Tide has for each account, and what to fix. Red needs you; grey clears itself.
          </p>
        </div>
        <HowBankDataWorks />
      </div>
      {!health && (
        <p role="alert" className="text-sm text-destructive">
          Coverage could not be loaded. Please reload the page.
        </p>
      )}
      {accounts.map((account) => {
        const link = links.find((l) => l.account_id === account.id)
        const feed = link ? bankHealth(link) : null
        const h = health?.[account.id]
        const spans = balances?.[account.id]?.spans ?? []
        const gaps = spans.filter((s) => s.status === 'gap').length
        const waiting = spans.filter((s) => s.status === 'waiting').length
        return (
          <article key={account.id} className="space-y-2 rounded-lg border p-3 text-sm">
            <h3 className="font-medium">{account.name}</h3>
            <p>
              {feed ? (
                <>
                  <Badge variant={VARIANT[feed.severity]}>Bank feed</Badge> {feed.title}.
                </>
              ) : links.length ? (
                <>
                  <Badge variant="outline">Bank feed</Badge> Not shared with Akahu. Add it under Add
                  or remove accounts in{' '}
                  <a
                    href="https://my.akahu.nz"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    Akahu
                  </a>
                  , then link it below. Until then, import its statements.
                </>
              ) : (
                <>
                  <Badge variant="outline">Bank feed</Badge> Not connected. Import statements.
                </>
              )}
            </p>
            {h && <CoverageStrip months={h.months} />}
            {h && !h.months.first && (
              <p className="text-muted-foreground">
                No transactions in the last 13 months.{' '}
                <Link href="/import" className="underline">
                  Import a statement
                </Link>
              </p>
            )}
            {h?.missing.map((r) => (
              <p key={r.from}>
                <Badge variant="danger">Missing</Badge> No transactions from {formatNzDay(r.from)}{' '}
                to {formatNzDay(r.to)} ({r.days} days).{' '}
                <Link href="/import" className="underline">
                  Import a statement for these dates
                </Link>
              </p>
            ))}
            {gaps > 0 && (
              <p>
                <Badge variant="danger">Balance</Badge> {gaps} balance{' '}
                {gaps === 1 ? 'check needs' : 'checks need'} a look. Open History on the account
                card above.
              </p>
            )}
            {gaps === 0 && waiting > 0 && (
              <p className="text-muted-foreground">
                <Badge variant="outline">Balance</Badge> Waiting for the latest bank transactions.
                This clears after the next daily sync.
              </p>
            )}
          </article>
        )
      })}
    </section>
  )
}
