import type { SupabaseClient } from '@supabase/supabase-js'
import type { PushRepo } from './evaluate'
import type { PushEvent, PushSubscriptionRecord } from './types'

export function pushRepo(db: SupabaseClient): PushRepo {
  return {
    async newEvents(householdId, events): Promise<PushEvent[]> {
      if (events.length === 0) return []
      const { data, error } = await db
        .from('notification_events')
        .upsert(
          events.map((e) => ({
            household_id: householdId,
            type: e.type,
            subject_key: e.subjectKey,
            period_key: e.periodKey,
          })),
          { onConflict: 'household_id,type,subject_key,period_key', ignoreDuplicates: true }
        )
        .select('type, subject_key, period_key')
      if (error) throw new Error(error.message)
      const inserted = new Set(
        (data ?? []).map((r) => `${r.type}|${r.subject_key}|${r.period_key}`)
      )
      return events.filter((e) => inserted.has(`${e.type}|${e.subjectKey}|${e.periodKey}`))
    },

    async subscriptions(householdId): Promise<PushSubscriptionRecord[]> {
      const { data, error } = await db
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('household_id', householdId)
      if (error) throw new Error(error.message)
      return (data ?? []) as PushSubscriptionRecord[]
    },

    async deleteSubscription(id) {
      const { error } = await db.from('push_subscriptions').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
  }
}
