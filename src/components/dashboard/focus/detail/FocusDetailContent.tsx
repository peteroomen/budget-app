'use client'

import type { FocusDetailView } from '@/lib/finance/focus-detail-view'
import { formatWholeNZD } from '../format'
import { FocusBrands } from './FocusBrands'
import { FocusHabits } from './FocusHabits'
import { FocusMonthlyChart } from './FocusMonthlyChart'
import { FocusWeeklyChart } from './FocusWeeklyChart'
import { largeLabels } from './detail-format'

function Section({
  title,
  note,
  children,
}: {
  title: string
  note?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="space-y-2.5">
      <div className="space-y-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {note && <p className="text-[12px] text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  )
}

/** The detail sheet's body: monthly trend, weekly line, brands and habit stats. */
export function FocusDetailContent({ view }: { view: FocusDetailView }) {
  const { goal } = view
  const names = largeLabels(goal.style)
  const threshold =
    view.large_threshold_cents === null ? null : formatWholeNZD(view.large_threshold_cents)
  return (
    <div className="space-y-7">
      <Section
        title="Month by month"
        note={
          <>
            {names.large} {threshold ? `are ${threshold} or more` : 'are large purchases'}
            {goal.style === 'one_off' ? ' from merchants that aren’t recurring' : ''}. Hatched
            months are in progress or have missing data.
          </>
        }
      >
        <FocusMonthlyChart view={view} />
      </Section>
      <Section
        title="Week by week"
        note="Monday to Sunday, so payday shops at the end of a month don’t hide the habit."
      >
        <FocusWeeklyChart view={view} />
      </Section>
      <Section
        title="Where it goes"
        note="Old normal is the monthly average over the baseline months."
      >
        <FocusBrands periods={view.brands} hasBaseline={goal.baseline_months.length > 0} />
      </Section>
      {view.habits && (
        <Section title="Habits">
          <FocusHabits habits={view.habits} baselineMonths={goal.baseline_months} />
        </Section>
      )}
    </div>
  )
}
