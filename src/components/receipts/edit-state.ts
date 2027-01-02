import { parseMoney } from '@/lib/import/validation'
import type { ReceiptDetail } from '@/lib/queries/receipts'
import type { ReceiptEdit } from '@/lib/actions/receipts'

export interface Line {
  key: string
  id: string | null
  name: string
  amount: string
  detail: string
  rawText: string
  unsure: boolean
  removed: boolean
}

type Item = ReceiptDetail['items'][number]

/** "3 × 250 g" */
function detail({ quantity, size_amount, size_unit }: Item): string {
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

export function toLine(item: Item): Line {
  return {
    key: item.id,
    id: item.id,
    name: item.name,
    amount: (item.amount_cents / 100).toFixed(2),
    detail: detail(item),
    rawText: item.raw_text,
    unsure: item.unsure,
    removed: false,
  }
}

export function newLine(): Line {
  return {
    key: crypto.randomUUID(),
    id: null,
    name: '',
    amount: '',
    detail: '',
    rawText: '',
    unsure: false,
    removed: false,
  }
}

export function lineCents(line: Line): number | null {
  return parseMoney(line.amount.replace('$', ''))
}

/** Lines minus the amount paid, or null while an amount is not a number yet. */
export function difference(lines: Line[], total: string): number | null {
  const paid = parseMoney(total.replace('$', ''))
  const cents = lines.filter((l) => !l.removed).map(lineCents)
  if (paid === null || cents.includes(null)) return null
  return cents.reduce<number>((sum, c) => sum + (c ?? 0), 0) - paid
}

export function lineChanges(
  lines: Line[],
  original: Line[]
): Pick<ReceiptEdit, 'items' | 'removed'> {
  const before = new Map(original.map((l) => [l.key, l]))
  const changed = lines.filter((l) => {
    const was = before.get(l.key)
    return !l.removed && (!was || was.name !== l.name || was.amount !== l.amount)
  })
  return {
    items: changed.map(({ id, name, amount }) => ({ id, name, amount })),
    removed: lines.flatMap((l) => (l.removed && l.id ? [l.id] : [])),
  }
}
