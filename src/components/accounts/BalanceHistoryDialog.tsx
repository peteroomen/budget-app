'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { deleteAccountBalance } from '@/lib/actions/balances'
import type { BalancePoint, ReconcileSpan } from '@/lib/finance/balances'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { formatCents, formatNzDay } from './balance-format'

const STATUS = {
  ok: { label: 'Reconciles', variant: 'accent' },
  small: { label: 'Within $1 / pending', variant: 'outline' },
  gap: { label: 'Unexplained', variant: 'danger' },
} as const

export function BalanceHistoryDialog({
  accountName,
  points,
  spans,
}: {
  accountName: string
  points: BalancePoint[]
  spans: ReconcileSpan[]
}) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  const router = useRouter()

  function remove(id: string) {
    setMessage('')
    start(async () => {
      const result = await deleteAccountBalance(id)
      setMessage(result.error ?? 'Balance removed.')
      router.refresh()
    })
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          History
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Balance history · {accountName}</DialogTitle>
          <DialogDescription>
            Between two balances, the change should equal the imported transactions in between,
            transfers included. An unexplained difference usually means missing or duplicated
            statements.
          </DialogDescription>
        </DialogHeader>
        {spans.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Reconciliation</h3>
            <ul className="space-y-2">
              {[...spans].reverse().map((s) => (
                <li key={`${s.from.id}-${s.to.id}`} className="rounded-md border p-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {formatNzDay(s.from.as_of_date)} → {formatNzDay(s.to.as_of_date)}
                    </span>
                    <Badge variant={STATUS[s.status].variant}>{STATUS[s.status].label}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {s.transaction_count} transactions · unexplained{' '}
                    <span className="font-mono">{formatCents(s.unexplained_cents)}</span>
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Recorded balances</h3>
          <ul className="divide-y text-sm">
            {points.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p>
                    {formatNzDay(p.as_of_date)} ·{' '}
                    <span className="font-mono">{formatCents(p.balance_cents)}</span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.source === 'akahu' ? 'Bank feed' : 'Manual'}
                    {p.note ? ` · ${p.note}` : ''}
                  </p>
                </div>
                {p.source === 'manual' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => remove(p.id)}
                    className="text-destructive hover:text-destructive"
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {message && (
            <p role="status" className="text-sm text-muted-foreground">
              {message}
            </p>
          )}
        </section>
      </DialogContent>
    </Dialog>
  )
}
