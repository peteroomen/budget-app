import { Badge } from '@/components/ui/badge'
import type { ReceiptDetail } from '@/lib/queries/receipts'
import { money } from './format'

type Item = ReceiptDetail['items'][number]

function amount({ quantity, size_amount, size_unit }: Item): string {
  const big = size_amount !== null && size_amount >= 1000 && size_unit !== 'count'
  const size =
    size_amount === null
      ? ''
      : size_unit === 'count'
        ? `${size_amount} pack`
        : big
          ? `${size_amount / 1000} ${size_unit === 'g' ? 'kg' : 'L'}`
          : `${size_amount} ${size_unit}`
  return [quantity === 1 ? '' : `${quantity} ×`, size].filter(Boolean).join(' ')
}

export function ReceiptItems({ items }: { items: Item[] }) {
  if (items.length === 0) return null
  return (
    <section>
      <h2 className="border-b pb-1 font-display text-body-sm font-semibold">
        {items.length} {items.length === 1 ? 'line' : 'lines'}
      </h2>
      <ul className="divide-y">
        {items.map((item) => (
          <li key={item.id} className="flex items-baseline gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-body-sm first-letter:uppercase">
                {item.name} <span className="text-muted-foreground">{amount(item)}</span>
              </p>
              <p className="truncate font-mono text-label text-muted-foreground">{item.raw_text}</p>
            </div>
            {item.unsure && <Badge variant="warn">Unsure</Badge>}
            <span className="font-mono text-body-sm tabular-nums">{money(item.amount_cents)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
