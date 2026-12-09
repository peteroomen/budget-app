'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import type { BankLink } from '@/lib/bank/status'
import { bankHealth } from '@/lib/bank/health'
import { setBankLinkEnabled, syncBankAccount } from '@/lib/actions/bank'

function time(value: string | null | undefined) {
  return value
    ? new Intl.DateTimeFormat('en-NZ', {
        timeZone: 'Pacific/Auckland',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : 'Not yet'
}
export function BankLinkCard({
  link,
  accountName,
  canManage,
}: {
  link: BankLink
  accountName: string
  canManage: boolean
}) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  const router = useRouter()
  const health = bankHealth(link)
  const fix = health.fix && !health.fix.href.startsWith('/settings') ? health.fix : null
  function act(sync: boolean) {
    setMessage('')
    start(async () => {
      try {
        if (sync) {
          const result = await syncBankAccount(link.id)
          setMessage(
            result.error ??
              (result.continuing
                ? 'Import will continue on the next sync. You can sync again to continue now.'
                : 'Sync completed. New transactions appear once Akahu has them.')
          )
        } else {
          const enabled = !link.enabled
          const result = await setBankLinkEnabled(link.id, enabled)
          setMessage(result.error ?? (enabled ? 'Connection resumed.' : 'Connection paused.'))
        }
        router.refresh()
      } catch {
        setMessage('Unable to complete this request. Please retry.')
      }
    })
  }
  return (
    <article className="min-w-0 space-y-3 rounded-lg border p-4">
      <div className="break-words">
        <h3 className="font-medium">{link.name}</h3>
        <p className="text-sm text-muted-foreground">Imports into {accountName}</p>
      </div>
      <div className="text-sm">
        <p
          className={health.severity === 'action' ? 'font-medium text-destructive' : 'font-medium'}
        >
          {health.title}
        </p>
        <p className="text-muted-foreground">{health.detail}</p>
        {fix && (
          <a
            href={fix.href}
            className="underline underline-offset-4"
            {...(fix.href.startsWith('http')
              ? { target: '_blank', rel: 'noopener noreferrer' }
              : {})}
          >
            {fix.label}
          </a>
        )}
      </div>
      <dl className="grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Akahu last checked ANZ</dt>
          <dd>{time(link.recent_refreshed_at)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tide last imported</dt>
          <dd>{time(link.last_success_at)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Checked for transactions up to</dt>
          <dd>{link.last_recent_date ?? 'Not yet'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Bank imports start from</dt>
          <dd>
            {link.cutover_date}.{' '}
            {link.initial_history_complete
              ? 'Earlier dates come from statements you import.'
              : `Still importing from ${link.history_cursor}.`}
          </dd>
        </div>
      </dl>
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending || !link.enabled} onClick={() => act(true)}>
            {pending ? 'Working…' : 'Sync now'}
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => act(false)}>
            {link.enabled ? 'Pause' : 'Resume'}
          </Button>
        </div>
      )}
      <p role="status" aria-live="polite" className="text-sm">
        {message}
      </p>
    </article>
  )
}
