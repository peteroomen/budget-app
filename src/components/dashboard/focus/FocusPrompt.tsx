'use client'

import { useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ArrowRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

const KEY = 'tide.focus-prompt-dismissed'
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const isDismissed = () => window.localStorage.getItem(KEY) === '1'

/** "Pick categories to cut back on →", until dismissed on this device. */
export function FocusPrompt() {
  // The server renders nothing, so a dismissed prompt never flashes.
  const dismissed = useSyncExternalStore(subscribe, isDismissed, () => true)
  if (dismissed) return null
  function dismiss() {
    window.localStorage.setItem(KEY, '1')
    listeners.forEach((l) => l())
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3 text-sm">
      <Link
        href="/budgets"
        className="flex items-center gap-1.5 underline-offset-4 hover:underline"
      >
        Pick categories to cut back on <ArrowRight className="h-3.5 w-3.5" />
      </Link>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        onClick={dismiss}
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  )
}
