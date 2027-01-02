// "Read it again" runs from this page.
export const maxDuration = 120

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { DeleteReceiptButton, ReadAgainButton } from '@/components/receipts/ReceiptActions'
import { ReceiptEditor } from '@/components/receipts/ReceiptEditor'
import { ReceiptMatchCard } from '@/components/receipts/ReceiptMatchCard'
import { ReceiptPhotos } from '@/components/receipts/ReceiptPhotos'
import { ReceiptStateBadge } from '@/components/receipts/ReceiptStateBadge'
import { getReceipt } from '@/lib/queries/receipts'
import { NEEDS_ATTENTION, receiptState } from '@/lib/receipts/state'

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const receipt = await getReceipt(id)
  if (!receipt) notFound()
  const state = receiptState(receipt)
  const { store, purchased_on, total_cents, review_reason, items } = receipt

  return (
    <div className="max-w-5xl space-y-3">
      <Link
        href="/receipts"
        className="inline-flex items-center gap-1 text-body-sm text-muted-foreground hover:underline"
      >
        <ChevronLeft className="h-4 w-4" />
        Receipts
      </Link>

      {receipt.status === 'ready' ? (
        <ReceiptEditor
          key={JSON.stringify([
            store,
            purchased_on,
            total_cents,
            review_reason,
            items.map((i) => [i.id, i.name, i.amount_cents]),
          ])}
          receipt={receipt}
          matchFirst={review_reason === null && NEEDS_ATTENTION.includes(state)}
          match={
            <ReceiptMatchCard
              receiptId={id}
              state={state}
              transaction={receipt.transaction}
              suggestions={receipt.suggestions}
            />
          }
        >
          {receipt.photo_count === 0 && (
            <p className="text-body-sm text-muted-foreground">
              Added from a chat, so there is no photo.
            </p>
          )}
          <DeleteReceiptButton receiptId={id} />
        </ReceiptEditor>
      ) : (
        <div className="max-w-md space-y-4">
          <h1 className="font-display text-display-h1 font-medium">{store ?? 'Receipt'}</h1>
          <div className="flex flex-wrap items-center gap-3">
            <ReceiptStateBadge state={state} />
            {state === 'failed' && <ReadAgainButton receiptId={id} />}
          </div>
          {receipt.photoUrls.length > 0 && (
            <ReceiptPhotos urls={receipt.photoUrls} pinned={false} />
          )}
          <DeleteReceiptButton receiptId={id} />
        </div>
      )}
    </div>
  )
}
