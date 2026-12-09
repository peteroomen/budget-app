'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { updateFocusTarget } from '@/lib/actions/focus'
import { Button } from '@/components/ui/button'
import type { FocusGoal } from '@/types'
import { CapCheckbox } from './CapCheckbox'
import { DollarField } from './DollarField'
import { centsToInput, describeMonths, formatDay, formatWholeNZD, inputToCents } from './money'

interface FocusTargetFormProps {
  goal: FocusGoal
  initialTargetCents?: number | undefined
  onDone: () => void
}

/** Changes an active goal's target from today; earlier months keep the old target. */
export function FocusTargetForm({ goal, initialTargetCents, onDone }: FocusTargetFormProps) {
  const [target, setTarget] = useState(centsToInput(initialTargetCents ?? goal.target_cents))
  const [setCap, setSetCap] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function save() {
    const cents = inputToCents(target)
    if (cents === null) return setError('Enter a target above $0')
    setError(null)
    startTransition(async () => {
      const result = await updateFocusTarget(goal.id, cents, { alsoSetCap: setCap })
      if (!result.data) return setError(result.error)
      if (result.error) toast.error(result.error)
      onDone()
    })
  }

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Old normal</dt>
          <dd className="font-mono tabular-nums">{formatWholeNZD(goal.baseline_cents)}</dd>
          <dd className="text-[11.5px] text-muted-foreground">
            {describeMonths(goal.baseline_months)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Since</dt>
          <dd>{formatDay(goal.started_on)}</dd>
        </div>
      </dl>
      <DollarField
        id="focus-new-target"
        label="Monthly target"
        value={target}
        onChange={setTarget}
        hint="A new target applies from today. Past months keep the target they had."
      />
      <CapCheckbox checked={setCap} onCheckedChange={setSetCap} />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="button" onClick={save} disabled={pending} className="w-full">
        {pending ? 'Saving…' : 'Save target'}
      </Button>
    </div>
  )
}
