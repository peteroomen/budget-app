import { useState } from 'react'
import Link from 'next/link'
import { confirmGroup, needsAnswer, splitGroup, type PhotoGroup } from '@/lib/receipts/groups'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { groupName, PhotoDialog } from './PhotoDialog'
import type { BatchPhoto, ReadState } from './useReceiptBatch'

interface Props {
  photos: BatchPhoto[]
  groups: PhotoGroup[]
  /** Set once reading starts. The groups are then fixed. */
  reads: ReadState[] | null
  onChange: (groups: PhotoGroup[]) => void
}

export function PhotoGroups({ photos, groups, reads, onChange }: Props) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <ul className="space-y-3">
        {groups.map((group, i) => (
          <li
            key={group.photos.join('-')}
            className={cn('rounded-xl border bg-card p-3', needsAnswer(group) && 'border-warning')}
          >
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 truncate text-body-sm font-medium">{groupName(group, i)}</p>
              {reads?.[i] ? (
                <ReadStatus read={reads[i]} />
              ) : (
                <p className="shrink-0 text-body-xs text-muted-foreground">
                  {group.photos.length} {group.photos.length === 1 ? 'photo' : 'photos'}
                </p>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {group.photos.map((p, n) => (
                <button
                  key={p}
                  type="button"
                  disabled={reads !== null}
                  aria-label={`${groupName(group, i)}, photo ${n + 1}`}
                  onClick={() => setOpen(p)}
                  className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                  <img
                    src={photos[p]!.url}
                    alt=""
                    className="h-24 w-[4.5rem] rounded-md border object-cover"
                  />
                </button>
              ))}
            </div>
            {!reads && needsAnswer(group) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <p className="mr-auto text-body-sm text-warning">Is this one receipt?</p>
                <Button
                  variant="outline"
                  className="h-10"
                  onClick={() => onChange(splitGroup(groups, i))}
                >
                  No, split it
                </Button>
                <Button
                  variant="outline"
                  className="h-10"
                  onClick={() => onChange(confirmGroup(groups, i))}
                >
                  Yes, one
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {open !== null && (
        <PhotoDialog
          photo={open}
          url={photos[open]!.url}
          groups={groups}
          onChange={onChange}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}

function ReadStatus({ read }: { read: ReadState }) {
  if (read.state === 'error')
    return <p className="text-right text-body-xs text-destructive">{read.message}</p>
  if (!('id' in read))
    return (
      <p className="shrink-0 text-body-xs text-muted-foreground">
        {read.state === 'waiting' ? 'Waiting' : 'Reading…'}
      </p>
    )
  return (
    <Link
      href={`/receipts/${read.id}`}
      className={`shrink-0 text-body-xs hover:underline ${read.state === 'ready' ? 'text-primary' : 'text-warning'}`}
    >
      {read.state === 'ready' ? 'Done, open it' : "Couldn't read, open it"}
    </Link>
  )
}
