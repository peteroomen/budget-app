import Link from 'next/link'
import { byMonth, needsYou, receiptDay, type ItemHit, type ReceiptRow } from '@/lib/receipts/browse'
import { filedWithWarning, receiptState } from '@/lib/receipts/state'
import { formatMonthLabel } from '@/lib/utils/month'
import { ReceiptStateBadge } from './ReceiptStateBadge'
import { day, money } from './format'

interface Props {
  receipts: ReceiptRow[]
  hits?: ItemHit[]
  /** Left out when the list is only part of each month. */
  showTotals: boolean
}

export function ReceiptList({ receipts, hits = [], showTotals }: Props) {
  return (
    <div className="space-y-7">
      {byMonth(receipts).map(({ month, totalCents, receipts: rows }) => (
        <section key={month}>
          <div className="flex items-baseline justify-between border-b pb-1.5">
            <h2 className="font-display text-body-sm font-semibold">{formatMonthLabel(month)}</h2>
            {showTotals && (
              <p className="font-mono text-body-sm tabular-nums text-muted-foreground">
                {money(totalCents)}
              </p>
            )}
          </div>
          <ul className="divide-y">
            {rows.map((receipt) => (
              <li key={receipt.id}>
                <Row receipt={receipt} hits={hits.filter((h) => h.receipt_id === receipt.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function Row({ receipt, hits }: { receipt: ReceiptRow; hits: ItemHit[] }) {
  const state = receiptState(receipt)
  const count = receipt.items[0]?.count ?? 0
  const facts = [
    day(receiptDay(receipt)),
    count > 0 && `${count} ${count === 1 ? 'item' : 'items'}`,
    state === 'waiting' && 'Not in bank yet',
    state === 'reading' && 'Reading',
  ].filter(Boolean)
  return (
    <Link
      href={`/receipts/${receipt.id}`}
      className="block rounded-sm py-3 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-sm font-medium">{receipt.store ?? 'Receipt'}</p>
          <p className="text-body-xs text-muted-foreground">{facts.join(' · ')}</p>
        </div>
        {needsYou(receipt) && (
          <ReceiptStateBadge state={filedWithWarning(receipt) ? 'check' : state} />
        )}
        <span className="font-mono text-body-sm tabular-nums">{money(receipt.total_cents)}</span>
      </div>
      {hits.length > 0 && (
        <ul className="mt-2 space-y-1 border-l-2 pl-3">
          {hits.map((hit, i) => (
            <li key={i} className="flex justify-between gap-3 text-body-xs text-muted-foreground">
              <span className="truncate first-letter:uppercase">{hit.name}</span>
              <span className="font-mono tabular-nums">{money(hit.amount_cents)}</span>
            </li>
          ))}
        </ul>
      )}
    </Link>
  )
}
