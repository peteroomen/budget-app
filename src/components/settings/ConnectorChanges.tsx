'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { undoConnectorChange } from '@/lib/actions/connector-access'
import type { ConnectorChange } from '@/lib/queries/connector'
import { Button } from '@/components/ui/button'

export function ConnectorChanges({ changes }: { changes: ConnectorChange[] }) {
  const [pending, start] = useTransition()
  if (changes.length === 0) return null

  function undo(change: ConnectorChange) {
    start(async () => {
      const { error, kept } = await undoConnectorChange(change.id)
      if (error) toast.error('Could not undo', { description: error })
      else
        toast.success(
          'Undone',
          kept > 0 ? { description: `${kept} changed since, so Tide left them.` } : undefined
        )
    })
  }

  return (
    <ul className="divide-y border-t">
      {changes.map((change) => (
        <li key={change.id} className="flex items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-body-sm">{change.summary}</p>
            <p className="text-label text-muted-foreground">
              {new Date(change.created_at).toLocaleDateString('en-NZ', {
                day: 'numeric',
                month: 'short',
                timeZone: 'Pacific/Auckland',
              })}
              {change.undone_at && ' · Undone'}
            </p>
          </div>
          {!change.undone_at && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => undo(change)}>
              Undo
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}
