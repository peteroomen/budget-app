'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { linkReceipt } from '@/lib/actions/receipts'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { ReceiptTransaction } from '@/lib/queries/receipts'
import type { ReceiptState } from '@/lib/receipts/state'
import { ReceiptStateBadge } from './ReceiptStateBadge'
import { day, money } from './format'

interface Props {
  receiptId: string
  state: ReceiptState
  transaction: ReceiptTransaction | null
  suggestions: ReceiptTransaction[]
}

function Row({ tx, children }: { tx: ReceiptTransaction; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-medium">{tx.merchant_name ?? tx.description}</p>
        <p className="text-label text-muted-foreground">
          {day(tx.date)} · <span className="font-mono tabular-nums">{money(tx.amount_cents)}</span>
        </p>
      </div>
      {children}
    </div>
  )
}

export function ReceiptMatchCard({ receiptId, state, transaction, suggestions }: Props) {
  const [pending, start] = useTransition()

  function link(transactionId: string | null, undoOf?: string) {
    start(async () => {
      const { error } = await linkReceipt(receiptId, transactionId)
      if (error) {
        toast.error(error)
        return
      }
      if (transactionId) toast.success('Receipt filed')
      else
        toast.success('Match undone', {
          action: { label: 'File it again', onClick: () => link(undoOf ?? null) },
        })
    })
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0 pb-2">
        <CardTitle className="text-display-card-title">Bank transaction</CardTitle>
        <ReceiptStateBadge state={suggestions.length > 0 ? 'check' : state} />
      </CardHeader>
      <CardContent>
        {transaction ? (
          <Row tx={transaction}>
            <Button variant="outline" disabled={pending} onClick={() => link(null, transaction.id)}>
              Undo
            </Button>
          </Row>
        ) : suggestions.length > 0 ? (
          <>
            <p className="text-body-sm text-muted-foreground">Is it one of these?</p>
            <div className="divide-y">
              {suggestions.map((tx) => (
                <Row key={tx.id} tx={tx}>
                  <Button variant="outline" disabled={pending} onClick={() => link(tx.id)}>
                    File here
                  </Button>
                </Row>
              ))}
            </div>
          </>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            {state === 'unmatched'
              ? 'Nothing in the bank matches this amount. Check the amount paid and the date.'
              : 'The bank usually takes a few days. Tide will file this when it arrives.'}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
