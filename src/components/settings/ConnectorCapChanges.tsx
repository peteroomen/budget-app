'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { undoConnectorCap } from '@/lib/actions/connector-access'
import type { ConnectorCapChange } from '@/lib/queries/connector'
import { Button } from '@/components/ui/button'

const nzd = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' })
const cap = (cents: number | null) => (cents === null ? 'No cap' : nzd.format(cents / 100))

export function ConnectorCapChanges({ changes }: { changes: ConnectorCapChange[] }) {
  const [pending, start] = useTransition()
  if (changes.length === 0) return null

  function undo(change: ConnectorCapChange) {
    start(async () => {
      const { error } = await undoConnectorCap(change.id)
      if (error) toast.error('Could not undo', { description: error })
      else toast.success(`${change.category}: ${cap(change.old_cents)}`)
    })
  }

  return (
    <ul className="divide-y border-t">
      {changes.map((change) => (
        <li key={change.id} className="flex items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-body-sm">{change.category}</p>
            <p className="text-label text-muted-foreground">
              <span className="font-mono tabular-nums">
                {cap(change.old_cents)} → {cap(change.new_cents)}
              </span>{' '}
              ·{' '}
              {new Date(change.created_at).toLocaleDateString('en-NZ', {
                day: 'numeric',
                month: 'short',
                timeZone: 'Pacific/Auckland',
              })}
            </p>
          </div>
          {change.current && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => undo(change)}>
              Undo
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}
