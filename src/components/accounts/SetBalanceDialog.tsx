'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { setAccountBalance } from '@/lib/actions/balances'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function SetBalanceDialog({
  accountId,
  accountName,
  today,
}: {
  accountId: string
  accountName: string
  today: string
}) {
  const [open, setOpen] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [state, action, pending] = useActionState(setAccountBalance, { error: null })
  const submitted = useRef(false)

  useEffect(() => {
    if (!pending && submitted.current && state.error === null) {
      setOpen(false)
      setFormKey((k) => k + 1)
      submitted.current = false
    }
  }, [pending, state])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) submitted.current = false
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Set balance
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Set balance · {accountName}</DialogTitle>
          <DialogDescription>
            The closing balance at the end of the day, for example from a statement. Use a minus
            sign if the account was overdrawn.
          </DialogDescription>
        </DialogHeader>
        <form
          key={formKey}
          action={(formData) => {
            submitted.current = true
            action(formData)
          }}
          className="space-y-4 pt-2"
        >
          <input type="hidden" name="accountId" value={accountId} />
          <div className="space-y-1.5">
            <Label htmlFor={`balance-amount-${accountId}`}>Balance (NZD)</Label>
            <Input
              id={`balance-amount-${accountId}`}
              name="amount"
              inputMode="decimal"
              placeholder="e.g. 2,450.18"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`balance-date-${accountId}`}>As at end of</Label>
            <Input
              id={`balance-date-${accountId}`}
              name="date"
              type="date"
              defaultValue={today}
              max={today}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`balance-note-${accountId}`}>Note</Label>
            <Input
              id={`balance-note-${accountId}`}
              name="note"
              maxLength={200}
              placeholder="e.g. July statement closing balance (optional)"
            />
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? 'Saving…' : 'Save balance'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
