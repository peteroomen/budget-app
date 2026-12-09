'use client'

import { useCallback, useEffect, useState } from 'react'
import { previewFocusGoal, type FocusGoalPreview } from '@/lib/actions/focus'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import type { FocusGoal } from '@/types'
import { FocusStartForm } from './FocusStartForm'
import { FocusTargetForm } from './FocusTargetForm'

interface FocusGoalSheetProps {
  categoryId: string
  categoryName: string
  /** The active goal: the sheet edits its target. Null: the sheet starts a new goal. */
  goal: FocusGoal | null
  activeCount: number
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Prefills the target form, e.g. from the dashboard's step-down suggestion. */
  initialTargetCents?: number
}

export function FocusGoalSheet(props: FocusGoalSheetProps) {
  const { categoryId, categoryName, goal, activeCount, open, onOpenChange, initialTargetCents } =
    props
  const [preview, setPreview] = useState<FocusGoalPreview | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || goal) return
    let live = true
    setPreview(null)
    setError(null)
    previewFocusGoal(categoryId).then((result) => {
      if (!live) return
      setPreview(result.data)
      setError(result.error)
    })
    return () => {
      live = false
    }
  }, [open, goal, categoryId])

  const close = useCallback(() => onOpenChange(false), [onOpenChange])

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="mb-5">
          <SheetTitle className="font-display text-xl font-medium">
            {goal ? 'Focus target' : 'Focus on'} · {categoryName}
          </SheetTitle>
          <SheetDescription>
            {goal
              ? 'Change what you are aiming for each month.'
              : 'Cut back on this category, measured against your old normal.'}
          </SheetDescription>
        </SheetHeader>
        {goal ? (
          <FocusTargetForm goal={goal} initialTargetCents={initialTargetCents} onDone={close} />
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : preview ? (
          <FocusStartForm
            categoryId={categoryId}
            preview={preview}
            activeCount={activeCount}
            onDone={close}
          />
        ) : (
          <div className="space-y-4" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
