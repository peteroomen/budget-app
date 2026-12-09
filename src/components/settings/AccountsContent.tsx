import { BankConnections } from '@/components/bank/BankConnections'
import type { AccountBalanceOverview } from '@/lib/queries/balances'
import type { Account } from '@/types'
import { AccountCard } from '@/components/accounts/AccountCard'
import { AddAccountDialog } from '@/components/accounts/AddAccountDialog'
import { DataHealth } from './DataHealth'

interface AccountsContentProps {
  accounts: Account[]
  /** Null when balances could not be loaded; the rest of the page still renders. */
  balances: Record<string, AccountBalanceOverview> | null
  today: string
  now: number
}

export function AccountsContent({ accounts, balances, today, now }: AccountsContentProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Linked accounts</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Your bank accounts and their latest balances.
          </p>
        </div>
        <AddAccountDialog />
      </div>

      {accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No accounts yet. Add one to get started.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
              balances={balances?.[account.id]}
              balancesUnavailable={balances === null}
              today={today}
              now={now}
            />
          ))}
        </div>
      )}
      {accounts.length > 0 && <DataHealth accounts={accounts} balances={balances} today={today} />}
      <BankConnections accounts={accounts} />
    </div>
  )
}
