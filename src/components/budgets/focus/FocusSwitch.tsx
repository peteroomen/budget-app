'use client'

import { useState, useTransition } from 'react'
import { endFocusGoal } from '@/lib/actions/focus'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import type { FocusGoal } from '@/types'
import { formatWholeNZD } from './money'

interface FocusSwitchProps {
  categoryName: string
  goal: FocusGoal | null
  /** Turning the switch on opens the start sheet; nothing is saved until it is submitted. */
  onStart: () => void
}

export function FocusSwitch({ categoryName, goal, onStart }: FocusSwitchProps) {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function end() {
    if (!goal) return
    setError(null)
    startTransition(async () => {
      const result = await endFocusGoal(goal.id)
      if (result.error) return setError(result.error)
      setConfirming(false)
    })
  }

  return (
    <>
      <Switch
        checked={goal !== null}
        onCheckedChange={(on) => (on ? onStart() : setConfirming(true))}
        aria-label={`Focus on ${categoryName}`}
        className="scale-75"
      />
      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>End this goal?</DialogTitle>
            <DialogDescription>
              {categoryName} stops being a focus category from today
              {goal && (
                <>
                  {' '}
                  (target <span className="font-mono">{formatWholeNZD(goal.target_cents)}</span>)
                </>
              )}
              . Past months keep their results, and the budget cap stays as it is.
            </DialogDescription>
          </DialogHeader>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
              Keep goal
            </Button>
            <Button variant="destructive" onClick={end} disabled={pending}>
              {pending ? 'Ending…' : 'End goal'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
