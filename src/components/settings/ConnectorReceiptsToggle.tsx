'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { setConnectorReceipts } from '@/lib/actions/connector-receipts'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

export function ConnectorReceiptsToggle({ initialOn }: { initialOn: boolean }) {
  const [on, setOn] = useState(initialOn)
  const [pending, startTransition] = useTransition()

  function onChange(next: boolean) {
    setOn(next)
    startTransition(async () => {
      const { error } = await setConnectorReceipts(next)
      if (error) {
        setOn(!next)
        toast.error('Could not save', { description: error })
      } else {
        toast.success(next ? 'Claude can add receipts' : 'Claude is read-only')
      }
    })
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="connector-receipts">Receipts from Claude</Label>
            <p className="text-xs text-muted-foreground">
              Let Claude save receipts you send in a chat, file them against transactions and undo a
              match. It cannot change anything else. This setting applies to you only.
            </p>
          </div>
          <Switch
            id="connector-receipts"
            checked={on}
            disabled={pending}
            onCheckedChange={onChange}
          />
        </div>
      </CardContent>
    </Card>
  )
}
