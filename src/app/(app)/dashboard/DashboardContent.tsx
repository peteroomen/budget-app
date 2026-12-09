import Link from 'next/link'
import { Suspense } from 'react'
import { getDashboardData } from '@/lib/queries/dashboard'
import { getFixedCostsSummary } from '@/lib/queries/recurring'
import { formatMonthLabel } from '@/lib/utils/month'
import { IncomeVsExpectedCard } from '@/components/dashboard/IncomeVsExpectedCard'
import { SpendVsBudgetedCard } from '@/components/dashboard/SpendVsBudgetedCard'
import { NetCard } from '@/components/dashboard/NetCard'
import { SpendByCategoryChart } from '@/components/dashboard/SpendByCategoryChart'
import { TopMerchantsTable } from '@/components/dashboard/TopMerchantsTable'
import { FixedCostsCard } from '@/components/dashboard/FixedCostsCard'
import { FocusSection } from '@/components/dashboard/focus/FocusSection'
import { FocusSectionSkeleton } from '@/components/dashboard/focus/FocusSectionSkeleton'

export async function DashboardContent({ month }: { month: string }) {
  const [data, fixedCosts] = await Promise.all([
    getDashboardData(month),
    getFixedCostsSummary(month),
  ])

  const receivedForCard =
    data.summary.expected_income_cents !== null
      ? data.summary.received_income_cents
      : data.summary.income_cents

  return (
    <>
      {data.transactionCount === 0 && (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No transactions for {formatMonthLabel(month)}.{' '}
          <Link href="/import" className="underline underline-offset-4 hover:text-foreground">
            Import a statement
          </Link>{' '}
          to get started.
        </div>
      )}

      <Suspense fallback={<FocusSectionSkeleton />}>
        <FocusSection month={month} />
      </Suspense>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <IncomeVsExpectedCard
          received_cents={receivedForCard}
          expected_cents={data.summary.expected_income_cents}
          month={month}
        />
        <SpendVsBudgetedCard
          spend_cents={data.summary.spend_cents}
          budgeted_cents={data.summary.total_budgeted_cents}
          hasBudget={data.budgetCount > 0}
        />
        <NetCard
          income_cents={data.summary.income_cents}
          spend_cents={data.summary.spend_cents}
          expected_income_cents={data.summary.expected_income_cents}
        />
        <FixedCostsCard summary={fixedCosts} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SpendByCategoryChart data={data.byCategory} />
        </div>
        <div>
          <TopMerchantsTable merchants={data.topMerchants} />
        </div>
      </div>
    </>
  )
}
