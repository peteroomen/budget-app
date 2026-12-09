import { Card, CardContent } from '@/components/ui/card'
import { getFocusSection } from '@/lib/queries/focus-dashboard'
import { FocusCategoryCard } from './FocusCategoryCard'
import { FocusPastMonthRow } from './FocusPastMonthRow'
import { FocusPrompt } from './FocusPrompt'
import { FocusSavedHero } from './FocusSavedHero'
import { formatDay } from './format'

function Heading({ children }: { children?: React.ReactNode }) {
  return (
    <h2 className="font-display text-display-card-title font-medium">
      Focus
      {children && (
        <span className="font-sans text-sm font-normal text-muted-foreground"> · {children}</span>
      )}
    </h2>
  )
}

/**
 * The dashboard's Focus section for a month: full cards for the current month, compact rows
 * for a past one, nothing before the first goal, and a prompt when no goals are active.
 */
export async function FocusSection({ month }: { month: string }) {
  const { data: view, error } = await getFocusSection(month)
  if (error || !view)
    return (
      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        {error ?? 'Focus figures are unavailable.'}
      </p>
    )
  if (view.kind === 'hidden') return null
  if (view.kind === 'prompt') return <FocusPrompt />

  if (view.kind === 'past')
    return (
      <section className="space-y-2">
        <Heading>Result vs target</Heading>
        <Card>
          <CardContent className="divide-y py-2">
            {view.rows.map((row) => (
              <FocusPastMonthRow key={row.goal.id} row={row} />
            ))}
          </CardContent>
        </Card>
      </section>
    )

  return (
    <section className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <Heading>
          {view.through ? `Data to ${formatDay(view.through)}` : 'No transactions yet'}
          {view.stale && view.through && ' · waiting for recent transactions'}
        </Heading>
        <FocusSavedHero saved={view.saved} estimateCents={view.estimate_cents} />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {view.cards.map((card) => (
          <FocusCategoryCard key={card.goal.id} card={card} />
        ))}
      </div>
    </section>
  )
}
