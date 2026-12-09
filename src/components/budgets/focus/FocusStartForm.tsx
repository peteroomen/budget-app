'use client'

import { useActionState, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { startFocusGoal, type FocusGoalPreview } from '@/lib/actions/focus'
import { defaultFocusTarget } from '@/lib/finance/focus-baseline'
import { FOCUS_GOAL_WARN_COUNT } from '@/lib/finance/focus-goals'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { FocusStyle } from '@/types'
import { CapCheckbox } from './CapCheckbox'
import { DollarField } from './DollarField'
import { centsToInput, describeMonths, formatDay, formatWholeNZD, inputToCents } from './money'

interface FocusStartFormProps {
  categoryId: string
  preview: FocusGoalPreview
  activeCount: number
  onDone: () => void
}

export function FocusStartForm({ categoryId, preview, activeCount, onDone }: FocusStartFormProps) {
  const computed = preview.baseline?.baseline_cents ?? null
  const [baseline, setBaseline] = useState(centsToInput(computed))
  const [target, setTarget] = useState(centsToInput(preview.defaultTargetCents))
  const [targetEdited, setTargetEdited] = useState(false)
  const [startOn, setStartOn] = useState(preview.startOptions.today)
  const [style, setStyle] = useState<FocusStyle>(preview.defaultStyle)
  const [setCap, setSetCap] = useState(true)
  const [inputError, setInputError] = useState<string | null>(null)
  const [state, action, pending] = useActionState(startFocusGoal, { data: null, error: null })

  useEffect(() => {
    if (!state.data) return
    // The goal is saved even when the cap write failed; say so and close.
    if (state.error) toast.error(state.error)
    onDone()
  }, [state, onDone])

  function changeBaseline(value: string) {
    setBaseline(value)
    const cents = inputToCents(value)
    // Keep the default target in step until the user types their own.
    if (!targetEdited && cents !== null) setTarget(centsToInput(defaultFocusTarget(cents)))
  }

  return (
    <form
      action={(form) => {
        const baselineCents = inputToCents(baseline)
        const targetCents = inputToCents(target)
        if (baselineCents === null) return setInputError('Enter a baseline above $0')
        if (targetCents === null) return setInputError('Enter a target above $0')
        setInputError(null)
        form.set('baseline_cents', String(baselineCents))
        form.set('target_cents', String(targetCents))
        action(form)
      }}
      className="space-y-5"
    >
      <input type="hidden" name="category_id" value={categoryId} />
      <input type="hidden" name="start_on" value={startOn} />
      <input type="hidden" name="style" value={style} />

      <DollarField
        id="focus-baseline"
        label="Old normal (monthly baseline)"
        value={baseline}
        onChange={changeBaseline}
        hint={
          preview.baseline ? (
            <>
              Median of {describeMonths(preview.baseline.months)}
              {inputToCents(baseline) !== computed && ' · overridden'}
            </>
          ) : (
            preview.baselineError
          )
        }
      />
      <DollarField
        id="focus-target"
        label="Monthly target"
        value={target}
        onChange={(value) => {
          setTarget(value)
          setTargetEdited(true)
        }}
        hint="Defaults to 85% of the baseline, rounded down to $100."
      />

      <div className="space-y-1.5">
        <Label htmlFor="focus-start">Start</Label>
        <Select value={startOn} onValueChange={setStartOn}>
          <SelectTrigger id="focus-start">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={preview.startOptions.today}>
              Today ({formatDay(preview.startOptions.today)})
            </SelectItem>
            <SelectItem value={preview.startOptions.nextMonth}>
              1st of next month ({formatDay(preview.startOptions.nextMonth)})
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="focus-style">Large purchases</Label>
        <Select value={style} onValueChange={(v) => setStyle(v as FocusStyle)}>
          <SelectTrigger id="focus-style">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="lumpy">Big shops and top-ups</SelectItem>
            <SelectItem value="one_off">Label one-offs</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <CapCheckbox checked={setCap} onCheckedChange={setSetCap} name="set_cap" />

      {activeCount >= FOCUS_GOAL_WARN_COUNT && (
        <p className="text-sm text-warning">
          This makes {activeCount + 1} focus goals. Two or three is easier to stick to.
        </p>
      )}
      {(inputError ?? (state.data ? null : state.error)) && (
        <p className="text-sm text-destructive">{inputError ?? state.error}</p>
      )}

      <Button type="submit" disabled={pending} className="w-full">
        {pending
          ? 'Starting…'
          : `Start goal${inputToCents(target) ? ` · ${formatWholeNZD(inputToCents(target)!)}` : ''}`}
      </Button>
    </form>
  )
}
