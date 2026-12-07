'use client'

import { useEffect, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { deletePushSubscription, savePushSubscription, sendTestPush } from '@/lib/actions/push'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'

const VAPID_PUBLIC = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export function PushToggle() {
  const [supported, setSupported] = useState(false)
  const [subscribed, setSubscribed] = useState(false)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    const ok =
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      !!VAPID_PUBLIC
    setSupported(ok)
    if (!ok) return
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setSubscribed(!!sub))
      .catch(() => {})
  }, [])

  async function subscribe() {
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        toast.error('Notifications blocked', {
          description: 'Allow notifications in your browser to subscribe.',
        })
        return
      }
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC!),
      })
      const keys = sub.toJSON().keys
      const res = await savePushSubscription({
        endpoint: sub.endpoint,
        p256dh: keys?.p256dh ?? '',
        auth: keys?.auth ?? '',
      })
      if (res.error) {
        toast.error('Could not subscribe', { description: res.error })
        return
      }
      setSubscribed(true)
      toast.success('Push on for this device')
    } catch {
      toast.error('Could not subscribe')
    }
  }

  async function unsubscribe() {
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        await sub.unsubscribe()
        await deletePushSubscription(sub.endpoint)
      }
      setSubscribed(false)
      toast.success('Push off for this device')
    } catch {
      toast.error('Could not unsubscribe')
    }
  }

  function test() {
    startTransition(async () => {
      const res = await sendTestPush()
      if (res.error) toast.error('No test sent', { description: res.error })
      else toast.success(`Test sent (${res.sent ?? 0})`)
    })
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="space-y-1">
          <Label>Push notifications</Label>
          <p className="text-xs text-muted-foreground">
            Alerts on this device when a budget cap is close, or a large or uncategorised
            transaction lands. Subscribe on each device you want alerts on.
          </p>
        </div>
        <div className="mt-4 flex gap-2">
          {!supported ? (
            <p className="text-xs text-muted-foreground">Not available in this browser.</p>
          ) : subscribed ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={unsubscribe}>
                Turn off
              </Button>
              <Button type="button" size="sm" disabled={pending} onClick={test}>
                {pending ? 'Sending…' : 'Send test'}
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" onClick={subscribe}>
              Turn on for this device
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
