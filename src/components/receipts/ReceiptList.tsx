import Link from 'next/link'
import { NEEDS_ATTENTION, receiptState, type ReceiptSummary } from '@/lib/receipts/state'
import { ReceiptStateBadge } from './ReceiptStateBadge'
import { day, money } from './format'

export function ReceiptList({ receipts }: { receipts: ReceiptSummary[] }) {
  const rows = receipts.map((receipt) => ({ receipt, state: receiptState(receipt) }))
  const groups = [
    { title: 'Needs you', rows: rows.filter((r) => NEEDS_ATTENTION.includes(r.state)) },
    { title: 'Waiting', rows: rows.filter((r) => r.state === 'waiting' || r.state === 'reading') },
    { title: 'Filed', rows: rows.filter((r) => r.state === 'filed' || r.state === 'filed_auto') },
  ].filter((g) => g.rows.length > 0)

  if (groups.length === 0)
    return (
      <p className="py-8 text-center text-body-sm text-muted-foreground">
        No receipts yet. Scan one after your next shop.
      </p>
    )

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.title}>
          <h2 className="border-b pb-1 font-display text-body-sm font-semibold">{group.title}</h2>
          <ul className="divide-y">
            {group.rows.map(({ receipt, state }) => (
              <li key={receipt.id}>
                <Link
                  href={`/receipts/${receipt.id}`}
                  className="flex items-center gap-3 py-3 transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-sm font-medium">
                      {receipt.store ?? 'Receipt'}
                    </p>
                    <p className="text-label text-muted-foreground">
                      {day(receipt.purchased_on ?? receipt.created_at.slice(0, 10))}
                    </p>
                  </div>
                  <ReceiptStateBadge state={state} />
                  <span className="font-mono text-body-sm tabular-nums">
                    {money(receipt.total_cents)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
