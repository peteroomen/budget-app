'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { loadFocusDetail } from '@/lib/actions/focus-detail'
import type { FocusDetailView } from '@/lib/finance/focus-detail-view'
import { formatDay, formatWholeNZD } from '../format'
import { FocusDetailContent } from './FocusDetailContent'

interface FocusDetailSheetProps {
  categoryId: string
  categoryName: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

function Loading() {
  return (
    <div className="space-y-6" aria-busy aria-label="Loading the trend">
      <Skeleton className="h-60 w-full" />
      <Skeleton className="h-48 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  )
}

/** The sheet frame: full screen on a phone, a wide side panel from `sm` up. */
export function FocusDetailFrame({
  title,
  view,
  open,
  onOpenChange,
  children,
}: {
  title: string
  view: FocusDetailView | null
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
}) {
  const g = view?.goal
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        // Keep the sheet at its top: focusing the first control (the brand tabs) scrolls it.
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="h-full w-full max-w-none overflow-y-auto p-4 pb-10 sm:max-w-2xl sm:p-6"
      >
        <SheetHeader className="mb-5 pr-8 text-left">
          <SheetTitle className="font-display text-xl font-medium">{title} over time</SheetTitle>
          <SheetDescription>
            {g ? (
              <>
                Target <span className="font-mono">{formatWholeNZD(g.target_cents)}</span> a month ·
                old normal <span className="font-mono">{formatWholeNZD(g.baseline_cents)}</span>
                {view?.through ? ` · data to ${formatDay(view.through)}` : ''}
              </>
            ) : (
              'Monthly and weekly trend, brands and habits'
            )}
          </SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  )
}

/** Loads the category's detail when the sheet first opens (a server action), then shows it. */
export function FocusDetailSheet({
  categoryId,
  categoryName,
  open,
  onOpenChange,
}: FocusDetailSheetProps) {
  const [view, setView] = useState<FocusDetailView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const result = await loadFocusDetail(categoryId).catch(() => ({
      data: null,
      error: 'The trend is unavailable right now. Please retry.',
    }))
    setView(result.data)
    setError(result.error)
    setLoading(false)
  }, [categoryId])

  useEffect(() => {
    if (open && !view && !loading && !error) void load()
  }, [open, view, loading, error, load])

  return (
    <FocusDetailFrame title={categoryName} view={view} open={open} onOpenChange={onOpenChange}>
      {view ? (
        <FocusDetailContent view={view} />
      ) : error ? (
        <div className="space-y-3 rounded-lg border border-dashed p-4 text-sm">
          <p className="text-muted-foreground">{error}</p>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : (
        <Loading />
      )}
    </FocusDetailFrame>
  )
}
