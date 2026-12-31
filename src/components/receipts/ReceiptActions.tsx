'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { deleteReceipt, readReceiptAgain } from '@/lib/actions/receipts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

export function ReadAgainButton({ receiptId }: { receiptId: string }) {
  const [pending, start] = useTransition()
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await readReceiptAgain(receiptId)
          if (result.error !== null) toast.error(result.error)
          else if (result.data.status === 'failed')
            toast.error("Still couldn't read it. Try clearer photos.")
        })
      }
    >
      {pending ? 'Reading…' : 'Read it again'}
    </Button>
  )
}

export function DeleteReceiptButton({ receiptId }: { receiptId: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()

  function confirm() {
    start(async () => {
      const { error } = await deleteReceipt(receiptId)
      if (error) {
        toast.error(error)
        return
      }
      setOpen(false)
      router.replace('/receipts')
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" className="text-destructive">
          Delete receipt
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this receipt?</DialogTitle>
          <DialogDescription>
            This removes the photos and items. The bank transaction stays. It cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
