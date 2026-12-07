'use server'

import { createClient as serviceClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { pushConfig } from '@/lib/push/config'
import { webPushSender } from '@/lib/push/sender'

interface SubscriptionInput {
  endpoint: string
  p256dh: string
  auth: string
}

export async function savePushSubscription(
  sub: SubscriptionInput
): Promise<{ error: string | null }> {
  if (!sub?.endpoint || !sub.p256dh || !sub.auth) return { error: 'Invalid subscription' }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('household_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile?.household_id) return { error: 'No household found' }

  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: user.id,
      household_id: profile.household_id,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      failed_at: null,
    },
    { onConflict: 'endpoint' }
  )
  if (error) return { error: error.message }
  return { error: null }
}

export async function deletePushSubscription(endpoint: string): Promise<{ error: string | null }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('user_id', user.id)
    .eq('endpoint', endpoint)
  if (error) return { error: error.message }
  return { error: null }
}

export async function sendTestPush(): Promise<{ error: string | null; sent?: number }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const config = pushConfig(false)
  if (!config) return { error: 'Push is not configured on the server' }

  const db = serviceClient(config.url, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: subs, error } = await db
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', user.id)
  if (error) return { error: error.message }
  if (!subs || subs.length === 0) return { error: 'No subscription on this device yet' }

  let send
  try {
    send = webPushSender({
      publicKey: config.publicKey,
      privateKey: config.privateKey,
      subject: config.subject,
    })
  } catch {
    return { error: 'Push keys on the server are not valid' }
  }
  let sent = 0
  for (const sub of subs) {
    const res = await send(sub, {
      title: 'Tide',
      body: 'Test notification — push is working.',
      url: '/dashboard',
      tag: 'test',
    })
    if (res.ok) sent += 1
    else if (res.gone) await db.from('push_subscriptions').delete().eq('id', sub.id)
  }
  return { error: null, sent }
}
