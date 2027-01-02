'use client'

import { useState } from 'react'
import { ZoomIn } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/** On a phone the photo scrolls inside its own strip, so it can stay on screen above the lines. */
export function ReceiptPhotos({ urls, pinned }: { urls: string[]; pinned: boolean }) {
  const [open, setOpen] = useState(false)
  const [large, setLarge] = useState(false)

  return (
    <div className={cn('z-10 bg-background lg:sticky lg:top-0', pinned && 'sticky top-0 pb-2')}>
      <div className="relative">
        <div
          tabIndex={0}
          role="group"
          aria-label="Receipt photos"
          className="h-52 overflow-y-auto overscroll-contain rounded-lg border bg-muted lg:h-[calc(100dvh-8rem)]"
        >
          {urls.map((url, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
            <img key={url} src={url} alt={`Receipt photo ${i + 1}`} className="w-full" />
          ))}
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="absolute bottom-2 right-2 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background/90 px-3 text-body-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ZoomIn className="h-4 w-4" />
          Zoom
        </button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          aria-describedby={undefined}
          className="block h-dvh max-w-none overflow-auto p-0 sm:h-[95dvh] sm:max-w-4xl [&>button:last-child]:fixed [&>button:last-child]:rounded-full [&>button:last-child]:bg-background [&>button:last-child]:p-2 [&>button:last-child]:opacity-100"
        >
          <DialogTitle className="sr-only">Receipt photos</DialogTitle>
          <button
            type="button"
            aria-label={large ? 'Make the photos smaller' : 'Make the photos larger'}
            onClick={() => setLarge(!large)}
            className={cn('block', large ? 'w-[220%] cursor-zoom-out' : 'w-full cursor-zoom-in')}
          >
            {urls.map((url, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
              <img key={url} src={url} alt={`Receipt photo ${i + 1}`} className="w-full" />
            ))}
          </button>
        </DialogContent>
      </Dialog>
    </div>
  )
}
