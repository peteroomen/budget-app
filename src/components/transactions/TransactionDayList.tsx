'use client'

import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { TransactionRow } from '@/lib/queries/transactions'
import type { Category } from '@/types'
import { Badge } from '@/components/ui/badge'
import { DeleteTransactionButton } from './DeleteTransactionButton'
import { NotePopover } from './NotePopover'
import { TransactionNoteText } from './TransactionNote'
import { ReceiptLink } from './ReceiptLink'
import { MobileCategorySelect } from './MobileCategorySelect'

interface Props {
  rows: TransactionRow[]
  categories: Category[]
  /** Transaction id to receipt id. */
  receiptLinks: Record<string, string>
  className?: string
}

interface DayGroup {
  dateStr: string // YYYY-MM-DD
  label: string // "Today" | "Yesterday" | "Wed, 21 May"
  daySpend: number // absolute cents (expenses only)
  transactions: TransactionRow[]
}

const nzd = new Intl.NumberFormat('en-NZ', {
  style: 'currency',
  currency: 'NZD',
  minimumFractionDigits: 2,
})

const nzdCompact = new Intl.NumberFormat('en-NZ', {
  style: 'currency',
  currency: 'NZD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

function formatDayLabel(dateStr: string): string {
  // dateStr is "YYYY-MM-DD" — parse parts explicitly to avoid UTC offset issues
  const parts = dateStr.split('-')
  const year = parseInt(parts[0] ?? '0', 10)
  const month = parseInt(parts[1] ?? '1', 10)
  const day = parseInt(parts[2] ?? '1', 10)
  const txDate = new Date(year, month - 1, day)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)

  if (txDate.getTime() === today.getTime()) return 'Today'
  if (txDate.getTime() === yesterday.getTime()) return 'Yesterday'

  return txDate.toLocaleDateString('en-NZ', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
}

function groupByDay(rows: TransactionRow[]): DayGroup[] {
  const map = new Map<string, TransactionRow[]>()

  // rows arrive sorted desc by date already
  for (const row of rows) {
    const d = row.date.slice(0, 10) // ensure YYYY-MM-DD
    if (!map.has(d)) map.set(d, [])
    map.get(d)!.push(row)
  }

  return Array.from(map.entries()).map(([dateStr, txns]) => ({
    dateStr,
    label: formatDayLabel(dateStr),
    daySpend: txns
      .filter((t) => t.amount_cents < 0 && t.category?.type !== 'transfer')
      .reduce((sum, t) => sum + Math.abs(t.amount_cents), 0),
    transactions: txns,
  }))
}

export function TransactionDayList({ rows, categories, receiptLinks, className }: Props) {
  const groups = useMemo(() => groupByDay(rows), [rows])

  if (rows.length === 0) {
    return (
      <p className={cn('py-8 text-center text-sm text-muted-foreground', className)}>
        No transactions found.
      </p>
    )
  }

  return (
    <div className={cn('space-y-4', className)}>
      {groups.map((group) => (
        <div key={group.dateStr}>
          {/* Day header */}
          <div className="flex items-center justify-between border-b pb-1">
            <span className="font-display text-body-sm font-semibold">{group.label}</span>
            {group.daySpend > 0 && (
              <span className="font-mono text-label text-muted-foreground">
                {nzdCompact.format(group.daySpend / 100)} spend
              </span>
            )}
          </div>

          {/* Transaction rows */}
          <div className="divide-y">
            {group.transactions.map((txn) => {
              const cat = categories.find((c) => c.id === txn.category_id)
              const isIncome = txn.amount_cents > 0
              const isTransfer = txn.category?.type === 'transfer' || cat?.type === 'transfer'

              return (
                <div
                  key={txn.id}
                  className={cn(
                    'grid items-center gap-x-2 py-2',
                    isTransfer && 'text-muted-foreground'
                  )}
                  style={{ gridTemplateColumns: '9px 1fr auto auto' }}
                >
                  {/* Category dot */}
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: cat?.color ?? '#9ca3af' }}
                  />

                  {/* Merchant + category */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p
                        className={cn(
                          'truncate text-body-sm font-medium leading-snug',
                          isTransfer && 'font-normal'
                        )}
                      >
                        {txn.merchant_name ?? txn.description}
                      </p>
                      {isTransfer && (
                        <Badge variant="outline" className="font-normal">
                          Transfer
                        </Badge>
                      )}
                      <NotePopover
                        transactionId={txn.id}
                        merchantLabel={txn.merchant_name ?? txn.description}
                        initialNote={txn.notes}
                        variant="mobile"
                      />
                      <ReceiptLink
                        receiptId={receiptLinks[txn.id]}
                        label={txn.merchant_name ?? txn.description}
                      />
                    </div>
                    <MobileCategorySelect
                      transactionId={txn.id}
                      merchantName={txn.merchant_name}
                      merchantLabel={txn.merchant_name ?? txn.description}
                      categoryId={txn.category_id}
                      categories={categories}
                    />
                    <TransactionNoteText
                      transactionId={txn.id}
                      serverNote={txn.notes}
                      className="mt-0.5"
                      textClassName="line-clamp-1"
                    />
                  </div>

                  {/* Amount */}
                  <span
                    className={cn(
                      'font-mono text-body-sm tabular-nums',
                      isIncome && !isTransfer ? 'text-success' : ''
                    )}
                  >
                    {isIncome ? '+' : ''}
                    {nzd.format(txn.amount_cents / 100)}
                  </span>

                  {/* Delete */}
                  <DeleteTransactionButton
                    transactionId={txn.id}
                    label={txn.merchant_name ?? txn.description}
                    variant="mobile"
                  />
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
