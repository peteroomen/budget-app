'use client'

import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FocusDetailSheet } from './detail/FocusDetailSheet'

/**
 * Wraps the card's sparkline so tapping it (or "Details") opens the category's detail sheet.
 * The sheet loads its data only when it opens.
 */
export function FocusDetailTrigger({
  categoryId,
  categoryName,
  children,
}: {
  categoryId: string
  categoryName: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-1">
      <div
        role="button"
        tabIndex={0}
        aria-label={`Open the ${categoryName} trend`}
        className="-mx-1 cursor-pointer rounded-md px-1 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOpen(true)
          }
        }}
      >
        {children}
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 h-7 px-2 text-[13px]"
        onClick={() => setOpen(true)}
      >
        Details <ChevronRight className="h-3.5 w-3.5" />
      </Button>
      <FocusDetailSheet
        categoryId={categoryId}
        categoryName={categoryName}
        open={open}
        onOpenChange={setOpen}
      />
    </div>
  )
}
