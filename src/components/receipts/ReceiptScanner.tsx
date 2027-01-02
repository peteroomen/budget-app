'use client'

import { useRef } from 'react'
import { Camera, Plus } from 'lucide-react'
import { needsAnswer } from '@/lib/receipts/groups'
import { MAX_BATCH } from '@/lib/receipts/photos'
import { Button } from '@/components/ui/button'
import { PhotoGroups } from './PhotoGroups'
import { useReceiptBatch } from './useReceiptBatch'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The page heading with its Add button, and the chosen photos below. */
export function ReceiptScanner({ children }: { children: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  const top = useRef<HTMLElement>(null)
  const batch = useReceiptBatch()
  const { groups, reads, busy, sorting, notice } = batch
  const count = groups.reduce((sum, g) => sum + g.photos.length, 0)
  const errors = reads?.filter((r) => r.state === 'error').length ?? 0
  const finished = reads?.filter((r) => 'id' in r).length ?? 0
  const pick = () => input.current?.click()

  return (
    <div className="space-y-4">
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label="Receipt photos"
        tabIndex={-1}
        onChange={(e) => {
          void batch.add(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <div className="flex items-center justify-between gap-3">
        {children}
        {count === 0 && !sorting && (
          <Button className="h-11 px-4" onClick={pick}>
            <Camera />
            Add receipts
          </Button>
        )}
      </div>

      {sorting > 0 ? (
        <p role="status" className="rounded-xl border bg-card p-4 text-body-sm">
          {sorting === 1 ? 'Opening the photo…' : `Sorting ${sorting} photos into receipts…`}
        </p>
      ) : (
        count > 0 && (
          <section
            ref={top}
            aria-label="New receipts"
            className="scroll-mt-4 space-y-3 border-b pb-6"
          >
            <div role="status">
              <p className="font-display text-display-hero-sm font-medium">
                {reads
                  ? busy
                    ? `${finished} of ${plural(groups.length, 'receipt')} read`
                    : errors > 0
                      ? `${plural(errors, 'receipt')} not added`
                      : `${plural(finished, 'receipt')} added`
                  : `${plural(count, 'photo')}, ${plural(groups.length, 'receipt')}`}
              </p>
              <p className="mt-1 text-body-sm text-muted-foreground">
                {reads
                  ? busy
                    ? 'A long receipt can take a minute. Keep this page open.'
                    : errors > 0
                      ? 'Try again, or add them later.'
                      : 'They are in the list below.'
                  : count === 1
                    ? 'Long receipt? Add more photos that overlap a little.'
                    : 'Tap a photo to move it to another receipt.'}
              </p>
            </div>
            {notice && (
              <p role="alert" className="text-body-sm text-warning">
                {notice}
              </p>
            )}
            <PhotoGroups
              photos={batch.photos}
              groups={groups}
              reads={reads}
              onChange={batch.setGroups}
            />
            <div className="flex flex-wrap gap-2">
              {(!reads || (errors > 0 && !busy)) && (
                <Button
                  className="h-11 flex-1 sm:flex-none"
                  disabled={groups.some(needsAnswer)}
                  onClick={() => {
                    top.current?.scrollIntoView({ block: 'start' })
                    void batch.read()
                  }}
                >
                  {reads ? 'Try again' : `Read ${plural(groups.length, 'receipt')}`}
                </Button>
              )}
              {!reads && count < MAX_BATCH && (
                <Button variant="outline" className="h-11" onClick={pick}>
                  <Plus />
                  Add photos
                </Button>
              )}
              {!busy && (
                <Button
                  variant={reads && errors === 0 ? 'default' : 'ghost'}
                  className="h-11"
                  onClick={batch.clear}
                >
                  {reads ? 'Done' : 'Cancel'}
                </Button>
              )}
            </div>
          </section>
        )
      )}
    </div>
  )
}
