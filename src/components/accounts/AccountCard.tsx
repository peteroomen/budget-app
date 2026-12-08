import { deleteAccount } from '@/lib/actions/accounts'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { AccountBalanceOverview } from '@/lib/queries/balances'
import type { Account, AccountType } from '@/types'
import { AccountBalanceSummary } from './AccountBalanceSummary'
import { BalanceHistoryDialog } from './BalanceHistoryDialog'
import { SetBalanceDialog } from './SetBalanceDialog'

const TYPE_LABELS: Record<AccountType, string> = {
  spending: 'Spending',
  saving: 'Saving',
}

export function AccountCard({
  account,
  balances,
  balancesUnavailable,
  today,
  now,
}: {
  account: Account
  balances: AccountBalanceOverview | undefined
  balancesUnavailable: boolean
  today: string
  now: number
}) {
  async function handleDelete() {
    'use server'
    await deleteAccount(account.id)
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
        <div>
          <CardTitle className="text-base">{account.name}</CardTitle>
          <CardDescription>
            {account.institution ? `${account.institution} · ` : ''}
            {TYPE_LABELS[account.type]} · {account.currency}
          </CardDescription>
        </div>
        <form action={handleDelete}>
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
          >
            Delete
          </Button>
        </form>
      </CardHeader>
      <CardContent className="space-y-3">
        {balancesUnavailable ? (
          <p className="text-sm text-muted-foreground">Balances are unavailable. Please retry.</p>
        ) : (
          <AccountBalanceSummary overview={balances} now={now} />
        )}
        <div className="flex flex-wrap gap-2">
          <SetBalanceDialog accountId={account.id} accountName={account.name} today={today} />
          {balances && balances.points.length > 0 && (
            <BalanceHistoryDialog
              accountName={account.name}
              points={balances.points}
              spans={balances.spans}
            />
          )}
        </div>
      </CardContent>
    </Card>
  )
}
