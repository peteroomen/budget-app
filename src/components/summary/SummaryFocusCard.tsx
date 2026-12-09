import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { FocusMonthResult } from '@/lib/finance/focus-results'

const nzd = new Intl.NumberFormat('en-NZ', {
  style: 'currency',
  currency: 'NZD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

const BADGE: Record<
  FocusMonthResult['result'],
  { label: string; variant: 'accent' | 'danger' | 'outline' }
> = {
  under_target: { label: 'Under target', variant: 'accent' },
  over_target: { label: 'Over target', variant: 'danger' },
  in_progress: { label: 'In progress', variant: 'outline' },
  incomplete: { label: 'Incomplete', variant: 'outline' },
}

/** The recap's focus goals: Claude's note, then each goal's figures and result. */
export function SummaryFocusCard({ note, goals }: { note: string; goals: FocusMonthResult[] }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>
          <span className="font-sans text-display-card-title font-medium uppercase tracking-[0.05em] text-muted-foreground">
            Focus goals
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-body-sm leading-relaxed text-muted-foreground">{note}</p>
        {goals.length > 0 && (
          <ul className="space-y-2 border-t border-border pt-4">
            {goals.map((g) => {
              const badge = BADGE[g.result]
              return (
                <li key={g.category_id} className="flex items-center gap-2.5 text-label">
                  <span className="flex-1 truncate font-medium">{g.category}</span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {nzd.format(g.actual_cents / 100)} of {nzd.format(g.target_cents / 100)}
                  </span>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
