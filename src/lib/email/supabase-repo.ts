import type { SupabaseClient } from '@supabase/supabase-js'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import type { Account, FocusGoal } from '@/types'
import type { RecordSendEntry, WeeklyEmailRepo, WeeklyRecipient } from './send'

const KIND = 'weekly'

export function weeklyEmailRepo(db: SupabaseClient): WeeklyEmailRepo {
  return {
    async households() {
      const { data, error } = await db.from('household_members').select('household_id')
      if (error) throw new Error(error.message)
      return [...new Set((data ?? []).map((r) => r.household_id as string))]
    },

    async sentStatus(householdId, periodKey) {
      const { data, error } = await db
        .from('email_send_log')
        .select('status')
        .eq('household_id', householdId)
        .eq('kind', KIND)
        .eq('period_key', periodKey)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return data ? (data.status as string) : null
    },

    async snapshot(householdId, from, to): Promise<FinancialSnapshot> {
      const { data, error } = await db.rpc('household_financial_snapshot', {
        p_household_id: householdId,
        p_from: from,
        p_to: to,
      })
      if (error || !data) throw new Error(error?.message ?? 'snapshot unavailable')
      return data as FinancialSnapshot
    },

    async recipients(householdId): Promise<WeeklyRecipient[]> {
      const { data: members, error: mErr } = await db
        .from('household_members')
        .select('user_id')
        .eq('household_id', householdId)
      if (mErr) throw new Error(mErr.message)
      const userIds = (members ?? []).map((m) => m.user_id as string)
      if (userIds.length === 0) return []

      await db.from('email_prefs').upsert(
        userIds.map((user_id) => ({ household_id: householdId, user_id })),
        { onConflict: 'household_id,user_id', ignoreDuplicates: true }
      )

      const { data: prefs, error: pErr } = await db
        .from('email_prefs')
        .select('user_id, weekly_opt_in, unsubscribe_token')
        .eq('household_id', householdId)
      if (pErr) throw new Error(pErr.message)

      const { data: profiles, error: prErr } = await db
        .from('profiles')
        .select('id, email, display_name')
        .in('id', userIds)
      if (prErr) throw new Error(prErr.message)

      const prefMap = new Map((prefs ?? []).map((p) => [p.user_id as string, p]))
      const profMap = new Map((profiles ?? []).map((p) => [p.id as string, p]))

      return userIds
        .map((userId) => {
          const pref = prefMap.get(userId)
          const prof = profMap.get(userId)
          return {
            userId,
            email: (prof?.email as string) ?? null,
            name: (prof?.display_name as string) ?? null,
            optIn: (pref?.weekly_opt_in as boolean) ?? true,
            token: (pref?.unsubscribe_token as string) ?? '',
          }
        })
        .filter((r) => r.token.length > 0)
    },

    async focus(householdId) {
      const [goals, accounts] = await Promise.all([
        db
          .from('focus_goals')
          .select('*')
          .eq('household_id', householdId)
          .order('started_on', { ascending: true })
          .order('created_at', { ascending: true }),
        db.from('accounts').select('*').eq('household_id', householdId),
      ])
      if (goals.error) throw new Error(goals.error.message)
      if (accounts.error) throw new Error(accounts.error.message)
      return {
        goals: (goals.data ?? []) as FocusGoal[],
        accounts: (accounts.data ?? []) as Account[],
      }
    },

    async recordSend(entry: RecordSendEntry) {
      const { error } = await db.from('email_send_log').upsert(
        {
          household_id: entry.householdId,
          kind: KIND,
          period_key: entry.periodKey,
          recipients: entry.recipients,
          status: entry.status,
          error: entry.error ?? null,
          sent_at: new Date().toISOString(),
        },
        { onConflict: 'household_id,kind,period_key' }
      )
      if (error) throw new Error(error.message)
    },
  }
}
