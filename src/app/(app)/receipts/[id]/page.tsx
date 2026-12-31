// "Read it again" runs from this page.
export const maxDuration = 120

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { DeleteReceiptButton, ReadAgainButton } from '@/components/receipts/ReceiptActions'
import { ReceiptDetailsForm } from '@/components/receipts/ReceiptDetailsForm'
import { ReceiptItems } from '@/components/receipts/ReceiptItems'
import { ReceiptMatchCard } from '@/components/receipts/ReceiptMatchCard'
import { ReceiptStateBadge } from '@/components/receipts/ReceiptStateBadge'
import { day, money } from '@/components/receipts/format'
import { getReceipt } from '@/lib/queries/receipts'
import { receiptState } from '@/lib/receipts/state'

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const receipt = await getReceipt(id)
  if (!receipt) notFound()
  const state = receiptState(receipt)

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <Link href="/receipts" className="text-body-sm text-muted-foreground hover:underline">
          Receipts
        </Link>
        <h1 className="mt-1 font-display text-display-h1 font-medium">
          {receipt.store ?? 'Receipt'}
        </h1>
        <p className="mt-1 text-body-sm text-muted-foreground">
          {day(receipt.purchased_on)} ·{' '}
          <span className="font-mono tabular-nums">{money(receipt.total_cents)}</span>
          {receipt.card_last4 && ` · card ending ${receipt.card_last4}`}
        </p>
      </div>

      {receipt.status === 'ready' ? (
        <>
          <ReceiptMatchCard
            receiptId={id}
            state={state}
            transaction={receipt.transaction}
            suggestions={receipt.suggestions}
          />
          <ReceiptDetailsForm
            key={`${receipt.review_reason}-${receipt.total_cents}-${receipt.purchased_on}`}
            receiptId={id}
            store={receipt.store}
            date={receipt.purchased_on}
            totalCents={receipt.total_cents}
            reason={receipt.review_reason}
          />
          <ReceiptItems items={receipt.items} />
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <ReceiptStateBadge state={state} />
          {state === 'failed' && <ReadAgainButton receiptId={id} />}
        </div>
      )}

      {receipt.photo_count === 0 && (
        <p className="text-body-sm text-muted-foreground">
          Added from a chat, so there is no photo.
        </p>
      )}
      {receipt.photoUrls.length > 0 && (
        <section>
          <h2 className="border-b pb-1 font-display text-body-sm font-semibold">Photos</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {receipt.photoUrls.map((url, i) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                  <img
                    src={url}
                    alt={`Receipt photo ${i + 1}`}
                    className="h-40 w-28 rounded-md border object-cover"
                  />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <DeleteReceiptButton receiptId={id} />
    </div>
  )
}
