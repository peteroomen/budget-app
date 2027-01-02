'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { setConnectorAccess } from '@/lib/actions/connector-access'
import type { ConnectorAccess, ConnectorPermission } from '@/lib/mcp/access'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

const COPY: Record<ConnectorPermission, { label: string; about: string; on: string; off: string }> =
  {
    receipts: {
      label: 'Receipts from Claude',
      about:
        'Let Claude save receipts you send in a chat, correct their lines, file them against transactions and undo a match.',
      on: 'Claude can add receipts',
      off: 'Claude can no longer add receipts',
    },
    budgets: {
      label: 'Budget caps from Claude',
      about:
        'Let Claude set a budget cap when you ask for it in a chat. It cannot remove a cap or change a goal.',
      on: 'Claude can set budget caps',
      off: 'Claude can no longer set budget caps',
    },
    transactions: {
      label: 'Transactions from Claude',
      about:
        'Let Claude set categories and notes when you ask for it in a chat, and remember the category of a shop. It cannot change amounts or delete anything.',
      on: 'Claude can set categories and notes',
      off: 'Claude can no longer set categories and notes',
    },
  }

interface Props {
  permission: ConnectorPermission
  initial: ConnectorAccess
  children?: React.ReactNode
}

export function ConnectorAccessToggle({ permission, initial, children }: Props) {
  const [access, setAccess] = useState(initial)
  const [pending, startTransition] = useTransition()
  const copy = COPY[permission]
  const id = `connector-${permission}`

  function onChange(next: boolean) {
    const before = access
    setAccess(next ? 'on' : 'off')
    startTransition(async () => {
      const { error } = await setConnectorAccess(permission, next)
      if (error) {
        setAccess(before)
        toast.error('Could not save', { description: error })
      } else {
        toast.success(next ? copy.on : copy.off)
      }
    })
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor={id}>{copy.label}</Label>
            <p className="text-xs text-muted-foreground">
              {copy.about} This setting applies to you only.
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
            id={id}
            checked={access !== 'off'}
            disabled={pending}
            onCheckedChange={onChange}
          />
        </div>
        {children}
      </CardContent>
    </Card>
  )
}
