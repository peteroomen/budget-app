import { Badge } from '@/components/ui/badge'
import { NEEDS_ATTENTION, STATE_LABEL, type ReceiptState } from '@/lib/receipts/state'

export function ReceiptStateBadge({ state }: { state: ReceiptState }) {
  const variant = NEEDS_ATTENTION.includes(state)
    ? 'warn'
    : state === 'filed' || state === 'filed_auto'
      ? 'accent'
      : 'outline'
  return (
    <Badge variant={variant} className="shrink-0">
      {STATE_LABEL[state]}
    </Badge>
  )
}
