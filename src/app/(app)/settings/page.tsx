export const maxDuration = 60

import { createClient } from '@/lib/supabase/server'
import { getAccounts } from '@/lib/queries/accounts'
import { getBalanceOverview } from '@/lib/queries/balances'
import { nzDate } from '@/lib/utils/month'
import { getCategories } from '@/lib/queries/categories'
import { getHouseholdSettings } from '@/lib/queries/household'
import {
  getConnectorAccess,
  getConnectorCapChanges,
  getConnectorChanges,
} from '@/lib/queries/connector'
import { getWeeklyEmailOptIn } from '@/lib/queries/email-prefs'
import { getCurrentUserContext } from '@/lib/queries/profile'
import { SettingsTabs } from '@/components/settings/SettingsTabs'
import { HouseholdContent } from '@/components/settings/HouseholdContent'
import { AccountsContent } from '@/components/settings/AccountsContent'
import { CategoriesContent } from '@/components/settings/CategoriesContent'
import { DangerZoneContent } from '@/components/settings/DangerZoneContent'

const VALID_TABS = ['household', 'accounts', 'categories', 'danger'] as const
type Tab = (typeof VALID_TABS)[number]

function parseTab(raw: string | undefined): Tab {
  return VALID_TABS.includes(raw as Tab) ? (raw as Tab) : 'household'
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; new?: string }>
}) {
  const sp = await searchParams
  const activeTab = parseTab(sp.tab)
  const openCreate = sp.new === '1'

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const isAdmin = user?.app_metadata?.role === 'admin'

  const [
    accounts,
    balances,
    categories,
    household,
    ctx,
    weeklyEmailOptIn,
    connectorReceipts,
    connectorBudgets,
    connectorCapChanges,
    connectorTransactions,
    connectorCategoryChanges,
    connectorNoteChanges,
    connectorReceiptChanges,
  ] = await Promise.all([
    getAccounts(),
    getBalanceOverview().catch((error: unknown) => {
      console.error('[balances] overview:', error instanceof Error ? error.message : error)
      return null
    }),
    getCategories(),
    getHouseholdSettings(),
    getCurrentUserContext(),
    getWeeklyEmailOptIn(),
    getConnectorAccess('receipts', user?.id),
    getConnectorAccess('budgets', user?.id),
    getConnectorCapChanges(),
    getConnectorAccess('transactions', user?.id),
    getConnectorChanges('categories'),
    getConnectorChanges('note'),
    getConnectorChanges('receipt'),
  ])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-display-h1 font-medium">Settings</h1>
        <p className="mt-0.5 text-body-sm text-muted-foreground">
          Household, accounts, categories, and danger zone.
        </p>
      </div>

      <SettingsTabs
        defaultTab={activeTab}
        isAdmin={isAdmin}
        householdContent={
          <HouseholdContent
            expectedMonthlyIncomeCents={household?.expected_monthly_income_cents ?? null}
            memberships={ctx?.memberships ?? []}
            activeHouseholdId={ctx?.activeHouseholdId ?? null}
            weeklyEmailOptIn={weeklyEmailOptIn}
            connectorReceipts={connectorReceipts}
            connectorBudgets={connectorBudgets}
            connectorCapChanges={connectorCapChanges}
            connectorTransactions={connectorTransactions}
            connectorTransactionChanges={[
              ...connectorCategoryChanges,
              ...connectorNoteChanges,
            ].sort((a, b) => b.created_at.localeCompare(a.created_at))}
            connectorReceiptChanges={connectorReceiptChanges}
            openCreateByDefault={openCreate}
          />
        }
        accountsContent={
          <AccountsContent
            accounts={accounts}
            balances={balances}
            today={nzDate()}
            now={Date.now()}
          />
        }
        categoriesContent={<CategoriesContent categories={categories} />}
        dangerContent={<DangerZoneContent />}
      />
    </div>
  )
}
