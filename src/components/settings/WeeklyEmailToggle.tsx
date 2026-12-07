'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { setWeeklyEmailOptIn } from '@/lib/actions/email-prefs'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

export function WeeklyEmailToggle({ initialOptIn }: { initialOptIn: boolean }) {
  const [optIn, setOptIn] = useState(initialOptIn)
  const [pending, startTransition] = useTransition()

  function onChange(next: boolean) {
    setOptIn(next)
    startTransition(async () => {
      const res = await setWeeklyEmailOptIn(next)
      if (res.error) {
        setOptIn(!next)
        toast.error('Could not save', { description: res.error })
      } else {
        toast.success(next ? 'Weekly email on' : 'Weekly email off')
      }
    })
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="weekly-email">Weekly email</Label>
            <p className="text-xs text-muted-foreground">
              A Monday summary of spend, budgets, and anything that needs review. The first Monday
              of each month recaps the previous month. This setting applies to you only.
            </p>
          </div>
          <Switch id="weekly-email" checked={optIn} disabled={pending} onCheckedChange={onChange} />
        </div>
      </CardContent>
    </Card>
  )
}
