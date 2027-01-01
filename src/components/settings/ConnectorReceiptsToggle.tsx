'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { setConnectorReceipts } from '@/lib/actions/connector-receipts'
import type { ReceiptAccess } from '@/lib/mcp/receipt-access'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

export function ConnectorReceiptsToggle({ initial }: { initial: ReceiptAccess }) {
  const [access, setAccess] = useState(initial)
  const [pending, startTransition] = useTransition()

  function onChange(next: boolean) {
    const before = access
    setAccess(next ? 'on' : 'off')
    startTransition(async () => {
      const { error } = await setConnectorReceipts(next)
      if (error) {
        setAccess(before)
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
            {access === 'some' && (
              <div className="space-y-2 pt-1">
                <p className="text-xs text-warning">
                  On for some connected apps, but not all. Turn it off to stop all of them.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => onChange(true)}
                >
                  Allow all
                </Button>
              </div>
            )}
          </div>
          <Switch
            id="connector-receipts"
            checked={access !== 'off'}
            disabled={pending}
            onCheckedChange={onChange}
          />
        </div>
      </CardContent>
    </Card>
  )
}
