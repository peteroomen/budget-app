import type { FocusCardView } from '@/lib/queries/focus-dashboard'
import { formatDay, formatWholeNZD } from './format'

/**
 * How large purchases explain the month: one-offs for `one_off` goals, and for `lumpy` goals
 * the big shops that landed in the last 4 weeks but before this month.
 */
export function FocusCardNote({ card }: { card: FocusCardView }) {
  if (card.one_offs?.length) {
    const [first, ...rest] = card.one_offs
    const total = card.one_offs.reduce((s, o) => s + o.amount_cents, 0)
    return (
      <p className="text-[12.5px] text-muted-foreground">
        Includes {card.one_offs.length} one-off{rest.length ? 's' : ''} (
        <span className="font-mono tabular-nums">{formatWholeNZD(total)}</span>
        {rest.length ? `, largest ${first!.merchant}` : `, ${first!.merchant}`})
      </p>
    )
  }
  if (card.earlier_big_shops?.length) {
    const days = card.earlier_big_shops
    const total = days.reduce((s, d) => s + d.cents, 0)
    const when =
      days.length === 1 ? `Big shop on ${formatDay(days[0]!.date)}` : `${days.length} big shops`
    return (
      <p className="text-[12.5px] text-muted-foreground">
        {when} (<span className="font-mono tabular-nums">{formatWholeNZD(total)}</span>){' '}
        {days.length === 1 ? 'is' : 'are'} in the last 4 weeks
      </p>
    )
  }
  return null
}
