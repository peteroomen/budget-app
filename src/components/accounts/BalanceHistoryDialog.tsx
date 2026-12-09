'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { deleteAccountBalance } from '@/lib/actions/balances'
import type { BalancePoint, ReconcileSpan } from '@/lib/finance/balances'
import { explainSpan } from '@/lib/finance/balance-explain'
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

const VARIANT = { ok: 'accent', small: 'outline', waiting: 'outline', gap: 'danger' } as const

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
            Tide checks each balance against the one before it: the change should equal the
            transactions in between, transfers included. A difference that stays usually means a
            missing or duplicated statement.
          </DialogDescription>
        </DialogHeader>
        {spans.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Balance checks</h3>
            <ul className="space-y-2">
              {[...spans].reverse().map((s) => {
                const e = explainSpan(s)
                return (
                  <li key={`${s.from.id}-${s.to.id}`} className="rounded-md border p-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {formatNzDay(s.from.as_of_date)} → {formatNzDay(s.to.as_of_date)}
                      </span>
                      <Badge variant={VARIANT[s.status]}>{e.label}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {s.transaction_count} transactions · difference{' '}
                      <span className="font-mono">{formatCents(s.unexplained_cents)}</span>
                    </p>
                    {s.status !== 'ok' && <p className="mt-1 text-xs">{e.summary}</p>}
                    {e.causes.length > 0 && (
                      <>
                        <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
                          {e.causes.map((c) => (
                            <li key={c}>{c}</li>
                          ))}
                        </ul>
                        <Link href="/import" className="mt-1 inline-block text-xs underline">
                          Import a statement for these dates
                        </Link>
                      </>
                    )}
                  </li>
                )
              })}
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
