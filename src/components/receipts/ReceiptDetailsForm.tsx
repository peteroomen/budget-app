'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { confirmReceipt } from '@/lib/actions/receipts'
import type { ReceiptReview } from '@/lib/receipts/parse'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const REASON: Record<ReceiptReview, string> = {
  missing: "Some details couldn't be read. Fill them in from the photo.",
  total: "The items don't add up to the total, so a line may be missing or misread.",
  duplicate: 'This looks like a receipt you already scanned. Delete it, or keep it if it is not.',
}

interface Props {
  receiptId: string
  store: string | null
  date: string | null
  totalCents: number | null
  reason: ReceiptReview | null
}

export function ReceiptDetailsForm({ receiptId, store, date, totalCents, reason }: Props) {
  const [open, setOpen] = useState(reason !== null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const value = (key: string) => String(form.get(key) ?? '')
    setError(null)
    start(async () => {
      const result = await confirmReceipt(receiptId, {
        store: value('store'),
        date: value('date'),
        total: value('total'),
      })
      if (result.error) return setError(result.error)
      setOpen(false)
      toast.success('Receipt saved')
    })
  }

  if (!open)
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        Edit details
      </Button>
    )

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border bg-card p-4">
      {reason && (
        <p role="status" className="text-body-sm text-warning">
          {REASON[reason]}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="store">Store</Label>
          <Input id="store" name="store" defaultValue={store ?? ''} maxLength={120} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="date">Date</Label>
          <Input id="date" name="date" type="date" defaultValue={date ?? ''} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="total">Paid by card</Label>
          <Input
            id="total"
            name="total"
            inputMode="decimal"
            defaultValue={totalCents === null ? '' : (totalCents / 100).toFixed(2)}
            required
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : reason ? 'Looks right' : 'Save'}
        </Button>
        {!reason && (
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}
