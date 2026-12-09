import { isValidMonth, currentMonth } from '@/lib/utils/month'
import Link from 'next/link'
import { Target, TrendingUp, Wallet, AlertTriangle, Settings } from 'lucide-react'
import { getBudgetsWithActuals } from '@/lib/queries/budgets'
import { getDashboardData } from '@/lib/queries/dashboard'
import { getActiveFocusGoals } from '@/lib/queries/focus'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { BudgetList } from '@/components/budgets/BudgetList'
import { OverBudgetCards } from '@/components/budgets/OverBudgetCards'
import { AllocationPanel } from '@/components/budgets/AllocationPanel'

const nzd = new Intl.NumberFormat('en-NZ', {
  style: 'currency',
  currency: 'NZD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

function formatNZD(cents: number) {
  return nzd.format(cents / 100)
}

interface BudgetsPageProps {
  searchParams: Promise<{ month?: string }>
}

export default async function BudgetsPage({ searchParams }: BudgetsPageProps) {
  const params = await searchParams
  const month =
    typeof params.month === 'string' && isValidMonth(params.month) ? params.month : currentMonth()

  const [dashboard, items, focusGoals] = await Promise.all([
    getDashboardData(month),
    getBudgetsWithActuals(month),
    getActiveFocusGoals(),
  ])

  // KPI totals
  const totalBudget = items.reduce((s, i) => s + (i.budget?.amount_cents ?? 0), 0)
  const totalSpent = dashboard.summary.spend_cents
  const remaining = Math.max(0, totalBudget - totalSpent)
  const overCount = items.filter((i) => i.budget && i.actual_cents > i.budget.amount_cents).length

  const [yr, mo] = month.split('-').map(Number)
  const monthLabel = new Date(yr!, mo! - 1, 1).toLocaleDateString('en-NZ', {
    month: 'long',
    year: 'numeric',
  })

  const kpis = [
    {
      label: 'Total budget',
      value: totalBudget > 0 ? formatNZD(totalBudget) : '—',
      sub: `${items.filter((i) => i.budget).length} categories`,
      icon: Target,
    },
    {
      label: 'Total spent',
      value: formatNZD(totalSpent),
      sub: totalBudget > 0 ? `${Math.round((totalSpent / totalBudget) * 100)}% of budget` : '',
      icon: TrendingUp,
    },
    {
      label: 'Remaining',
      value: totalBudget > 0 ? formatNZD(remaining) : '—',
      sub: totalBudget > 0 ? `${Math.round((remaining / totalBudget) * 100)}% left` : '',
      icon: Wallet,
    },
    {
      label: 'Over budget',
      value: overCount.toString(),
      sub: overCount > 0 ? 'Needs attention' : 'All on track',
      icon: AlertTriangle,
      highlight: overCount > 0,
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-display-h1 font-medium">Budgets</h1>
          <p className="mt-0.5 text-body-sm text-muted-foreground">
            {items.length} categories · standing caps · spend for {monthLabel}
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="mt-1 shrink-0">
          <Link href="/settings?tab=categories">
            <Settings size={14} className="mr-1.5" />
            Manage categories
          </Link>
        </Button>
      </div>

      <AllocationPanel
        expectedIncomeCents={dashboard.summary.expected_income_cents}
        totalBudgetedCents={totalBudget}
      />

      {/* KPI stat row */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          return (
            <Card key={kpi.label}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-label-caps uppercase tracking-[0.05em] font-medium text-muted-foreground">
                    {kpi.label}
                  </p>
                  <Icon
                    className={`h-4 w-4 shrink-0 mt-0.5 ${kpi.highlight ? 'text-destructive' : 'text-muted-foreground/50'}`}
                  />
                </div>
                <p
                  className={`mt-1 font-display text-display-metric font-medium tabular-nums leading-none ${
                    kpi.highlight ? 'text-destructive' : 'text-foreground'
                  }`}
                >
                  {kpi.value}
                </p>
                {kpi.sub && <p className="mt-1 text-label text-muted-foreground">{kpi.sub}</p>}
              </CardContent>
            </Card>
          )
        })}
      </div>

      <p className="text-body-sm text-muted-foreground">
        Total spent includes uncategorised expenses and subtracts refunds. Uncategorised
        transactions need review.
      </p>

      <OverBudgetCards items={items} />

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-sm text-muted-foreground">
            No categories yet. Add some to start budgeting.
          </p>
          <Button asChild size="sm">
            <Link href="/settings?tab=categories">Add categories</Link>
          </Button>
        </div>
      ) : (
        <BudgetList items={items} month={month} focusGoals={focusGoals} />
      )}
    </div>
  )
}
