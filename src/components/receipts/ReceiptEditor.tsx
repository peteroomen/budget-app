'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { saveReceipt } from '@/lib/actions/receipts'
import type { ReceiptDetail } from '@/lib/queries/receipts'
import type { ReceiptReview } from '@/lib/receipts/parse'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ReceiptDetailsFields, type Details } from './ReceiptDetailsFields'
import { ReceiptLines } from './ReceiptLines'
import { ReceiptPhotos } from './ReceiptPhotos'
import { difference, lineChanges, toLine } from './edit-state'
import { day, money } from './format'

const REASON: Record<Exclude<ReceiptReview, 'total'>, string> = {
  missing: 'Tide could not read some details. Fill them in from the photo.',
  duplicate:
    'You may already have this receipt. Delete it, or keep it if it is a separate purchase.',
}

interface Props {
  receipt: ReceiptDetail
  /** The bank match, above the lines when it needs an answer. */
  matchFirst: boolean
  match: React.ReactNode
  children: React.ReactNode
}

export function ReceiptEditor({ receipt, matchFirst, match, children }: Props) {
  const reason = receipt.review_reason
  const saved: Details = {
    store: receipt.store ?? '',
    date: receipt.purchased_on ?? '',
    total: receipt.total_cents === null ? '' : (receipt.total_cents / 100).toFixed(2),
  }
  const original = receipt.items.map(toLine)
  const [details, setDetails] = useState(saved)
  const [lines, setLines] = useState(original)
  const [showDetails, setShowDetails] = useState(reason === 'missing')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const changes = lineChanges(lines, original)
  const dirty =
    changes.items.length + changes.removed.length > 0 ||
    (Object.keys(saved) as (keyof Details)[]).some((k) => saved[k] !== details[k])
  const active = dirty || reason !== null
  const off = difference(lines, details.total)
  const photos = receipt.photoUrls

  function save() {
    setError(null)
    start(async () => {
      const result = await saveReceipt(receipt.id, { ...details, ...changes })
      if (result.error) return setError(result.error)
      toast.success('Receipt saved')
    })
  }

  function discard() {
    setDetails(saved)
    setLines(original)
    setError(null)
  }

  return (
    <div
      className={cn(
        'grid gap-6',
        photos.length > 0 && 'lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10'
      )}
    >
      <div className="min-w-0 lg:col-start-1 lg:row-start-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-display-h1 font-medium">
              {receipt.store ?? 'Receipt'}
            </h1>
            <p className="mt-1 text-body-sm text-muted-foreground">
              {day(receipt.purchased_on)} ·{' '}
              <span className="font-mono tabular-nums">{money(receipt.total_cents)}</span>
              {receipt.card_last4 && ` · card ending ${receipt.card_last4}`}
            </p>
          </div>
          {!showDetails && (
            <Button variant="outline" className="shrink-0" onClick={() => setShowDetails(true)}>
              Edit details
            </Button>
          )}
        </div>
        {reason && reason !== 'total' && (
          <p
            role="status"
            className="mt-4 rounded-lg bg-warning/10 px-3 py-2.5 text-body-sm text-warning"
          >
            {REASON[reason]}
          </p>
        )}
        {showDetails && (
          <div className="mt-4">
            <ReceiptDetailsFields details={details} onChange={setDetails} disabled={pending} />
          </div>
        )}
      </div>

      {photos.length > 0 && (
        <div className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block">
          <ReceiptPhotos urls={photos} pinned={active} />
        </div>
      )}

      <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-2">
        {matchFirst ? <div>{match}</div> : null}
        <ReceiptLines lines={lines} onChange={setLines} disabled={pending} />
        {matchFirst ? null : <div>{match}</div>}
        {children}
      </div>

      {active && (
        <div className="sticky bottom-0 z-20 -mx-8 border-t bg-background px-8 py-3 lg:col-span-full">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p role="status" className="text-body-sm">
              {off === null ? (
                <span className="text-muted-foreground">
                  Fill in every price to check the total
                </span>
              ) : off === 0 ? (
                <span className="text-primary">The lines add up</span>
              ) : (
                <span className="text-warning">
                  Lines are <span className="font-mono tabular-nums">{money(Math.abs(off))}</span>{' '}
                  {off < 0 ? 'under' : 'over'} the amount paid
                </span>
              )}
            </p>
            <div className="ml-auto flex gap-2">
              {dirty && (
                <Button variant="ghost" className="h-10" disabled={pending} onClick={discard}>
                  Discard
                </Button>
              )}
              <Button className="h-10" disabled={pending} onClick={save}>
                {pending
                  ? 'Saving…'
                  : dirty
                    ? 'Save changes'
                    : reason === 'duplicate'
                      ? 'Keep it'
                      : 'Looks right'}
              </Button>
            </div>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-body-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
