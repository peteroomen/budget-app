import type { SavedVsBaseline } from '@/lib/finance/focus-calc'
import { formatWholeNZD, longDay } from './format'

interface FocusSavedHeroProps {
  saved: SavedVsBaseline
  estimateCents: number | null
}

/**
 * Saved against the old normal over complete months since each goal started. Shown honestly
 * when negative; this month's figure is a separate, labelled estimate.
 */
export function FocusSavedHero({ saved, estimateCents }: FocusSavedHeroProps) {
  const total = saved.total_cents
  return (
    <div className="space-y-0.5 sm:text-right">
      {saved.counted.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Saved vs old normal: first result on{' '}
          {saved.first_result_on ? longDay(saved.first_result_on) : 'the 1st'}
        </p>
      ) : (
        <>
          <p className="font-display text-display-hero font-medium tabular-nums">
            {formatWholeNZD(Math.abs(total))}
          </p>
          <p className="text-sm text-muted-foreground">
            {total >= 0 ? 'saved vs old normal' : 'above old normal so far'}
          </p>
        </>
      )}
      {saved.skipped.length > 0 && (
        <p className="text-[11.5px] text-muted-foreground">
          {saved.skipped.length} month{saved.skipped.length === 1 ? '' : 's'} left out: incomplete
          data
        </p>
      )}
      {estimateCents !== null && (
        <p className="text-[12.5px] text-muted-foreground">
          {estimateCents >= 0 ? 'On track to save about ' : 'Heading for about '}
          <span className="font-mono tabular-nums">{formatWholeNZD(Math.abs(estimateCents))}</span>
          {estimateCents >= 0 ? ' this month' : ' above old normal this month'} (estimate)
        </p>
      )}
    </div>
  )
}
