'use client'

import { useState } from 'react'
import { FocusGoalSheet } from '@/components/budgets/focus/FocusGoalSheet'
import { Button } from '@/components/ui/button'
import type { FocusGoal } from '@/types'
import { formatWholeNZD } from './format'

interface FocusStepDownProps {
  goal: FocusGoal
  categoryName: string
  suggestedCents: number
}

/** "Under target twice in a row. Lower it to $X?" Opens the target sheet with X filled in. */
export function FocusStepDown({ goal, categoryName, suggestedCents }: FocusStepDownProps) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-primary/5 px-3 py-2 text-sm">
      <span>
        Under target twice in a row. Lower it to{' '}
        <span className="font-mono tabular-nums">{formatWholeNZD(suggestedCents)}</span>?
      </span>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        Review target
      </Button>
      <FocusGoalSheet
        categoryId={goal.category_id}
        categoryName={categoryName}
        goal={goal}
        activeCount={0}
        open={open}
        onOpenChange={setOpen}
        initialTargetCents={suggestedCents}
      />
    </div>
  )
}
