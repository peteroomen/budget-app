import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { FocusCardView } from '@/lib/queries/focus-dashboard'
import { FocusCardNote } from './FocusCardNote'
import { FocusCardStats } from './FocusCardStats'
import { FocusDetailTrigger } from './FocusDetailTrigger'
import { FocusMonthBar } from './FocusMonthBar'
import { FocusStepDown } from './FocusStepDown'
import { FocusTrendSparkline } from './FocusTrendSparkline'
import { formatDay, formatWholeNZD } from './format'

const money = (cents: number) => (
  <span className="font-mono tabular-nums">{formatWholeNZD(cents)}</span>
)

function Upcoming({ card }: { card: FocusCardView }) {
  const { goal } = card
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm">
      <div>
        <dt className="text-muted-foreground">Starts</dt>
        <dd>{formatDay(goal.started_on)}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Old normal</dt>
        <dd>{money(goal.baseline_cents)} a month</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-muted-foreground">Spent so far this month</dt>
        <dd>{money(card.spent_cents)}</dd>
      </div>
    </dl>
  )
}

/** One focus category this month: pace, what's left, rolling figures and the trend. */
export function FocusCategoryCard({ card }: { card: FocusCardView }) {
  const { goal, category } = card
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-baseline justify-between gap-3">
          <CardTitle className="font-display text-display-card-title font-medium">
            {category.name}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {card.upcoming ? 'Target ' : <>{money(card.spent_cents)} of </>}
            {money(goal.target_cents)}
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {card.upcoming ? (
          <Upcoming card={card} />
        ) : (
          <>
            <FocusMonthBar
              spentCents={card.spent_cents}
              targetCents={goal.target_cents}
              pace={card.pace}
            />
            <FocusCardStats card={card} />
            <FocusCardNote card={card} />
            {card.step_down && (
              <FocusStepDown
                goal={goal}
                categoryName={category.name}
                suggestedCents={card.step_down.suggested_cents}
              />
            )}
          </>
        )}
        <FocusDetailTrigger categoryId={category.id} categoryName={category.name}>
          <FocusTrendSparkline
            series={card.series}
            baselineCents={goal.baseline_cents}
            targetCents={goal.target_cents}
          />
        </FocusDetailTrigger>
      </CardContent>
    </Card>
  )
}
