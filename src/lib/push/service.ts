import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/lib/bank/akahu'
import { focusSnapshotFrom } from '@/lib/finance/focus-view'
import { monthDateRange, nextMonth, nzDate, prevMonth } from '@/lib/utils/month'
import type { Account, FocusGoal } from '@/types'
import { isFocusWeeklyTime } from '@/lib/finance/focus-weekly'
import { pushConfig } from './config'
import { pushRepo } from './supabase-repo'
import { runPushEvaluation } from './evaluate'
import { webPushSender } from './sender'
import type { ClassifyOptions } from './classify'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'

export interface EvaluateHouseholdResult {
  status: 'disabled' | 'snapshot_error' | 'query_error' | 'ok'
  events?: number
  sent?: number
  pruned?: number
}

/**
 * Evaluate and push a household's events after an import or sync. Returns 'disabled' when
 * the flag/VAPID/production gate is not met, so callers can fire it without a guard.
 */
export async function evaluateHouseholdPush(params: {
  householdId: string
  sinceIso: string
  now?: Date
  classifyOptions?: ClassifyOptions
}): Promise<EvaluateHouseholdResult> {
  const config = pushConfig()
  if (!config) return { status: 'disabled' }

  const now = params.now ?? new Date()
  const db = createClient(config.url, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const today = nzDate(now)
  const capFrom = monthDateRange(prevMonth(today.slice(0, 7))).dateFrom
  const focus = await loadFocus(db, params.householdId, today)
  const from = focus && focus.from < capFrom ? focus.from : capFrom
  const { data: snap, error } = await db.rpc('household_financial_snapshot', {
    p_household_id: params.householdId,
    p_from: from,
    p_to: today,
  })
  if (error || !snap) return { status: 'snapshot_error' }

  const { data: recent, error: rErr } = await db
    .from('transactions')
    .select('id, source, accounts!inner(household_id)')
    .eq('accounts.household_id', params.householdId)
    .is('bank_removed_at', null)
    .gte('created_at', params.sinceIso)
  if (rErr) return { status: 'query_error' }
  const newTransactionIds = (recent ?? []).map((r) => r.id as string)
  const newBankTransactionIds = (recent ?? [])
    .filter((r) => r.source === 'bank')
    .map((r) => r.id as string)

  const result = await runPushEvaluation({
    repo: pushRepo(db),
    send: webPushSender({
      publicKey: config.publicKey,
      privateKey: config.privateKey,
      subject: config.subject,
    }),
    householdId: params.householdId,
    snapshot: snap as FinancialSnapshot,
    newTransactionIds,
    newBankTransactionIds,
    now,
    ...(focus ? { focus } : {}),
    ...(params.classifyOptions ? { classifyOptions: params.classifyOptions } : {}),
  })
  return { status: 'ok', ...result }
}

/** household_financial_snapshot accepts at most 1461 days. */
const MAX_SNAPSHOT_DAYS = 1460

/**
 * A household's focus goals and accounts, and the snapshot start the focus figures need.
 * Null with no goals, or when they can't be read: cap and spend alerts still go out.
 */
async function loadFocus(
  db: SupabaseClient,
  householdId: string,
  today: string
): Promise<{ goals: FocusGoal[]; accounts: Account[]; from: string } | null> {
  const [goals, accounts] = await Promise.all([
    db
      .from('focus_goals')
      .select('*')
      .eq('household_id', householdId)
      .order('started_on', { ascending: true })
      .order('created_at', { ascending: true }),
    db.from('accounts').select('*').eq('household_id', householdId),
  ])
  if (goals.error || accounts.error || !goals.data?.length) return null
  const limit = `${nextMonth(addDays(today, -MAX_SNAPSHOT_DAYS).slice(0, 7))}-01`
  const wanted = focusSnapshotFrom(goals.data as FocusGoal[], today.slice(0, 7))
  return {
    goals: goals.data as FocusGoal[],
    accounts: (accounts.data ?? []) as Account[],
    from: wanted < limit ? limit : wanted,
  }
}

export interface FocusWeeklyPushResult {
  status: 'disabled' | 'not_due' | 'query_error' | 'ok'
  households?: { householdId: string; status: EvaluateHouseholdResult['status']; sent?: number }[]
}

/**
 * The Sunday-evening run: evaluate every household with an active focus goal, so
 * `focus_weekly` goes out (deduped per ISO week). Other due events go out with it.
 */
export async function runFocusWeeklyPush(now: Date = new Date()): Promise<FocusWeeklyPushResult> {
  const config = pushConfig()
  if (!config) return { status: 'disabled' }
  if (!isFocusWeeklyTime(now)) return { status: 'not_due' }
  const db = createClient(config.url, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db.from('focus_goals').select('household_id').is('ended_on', null)
  if (error) return { status: 'query_error' }
  const ids = [...new Set((data ?? []).map((r) => r.household_id as string))]
  const households: NonNullable<FocusWeeklyPushResult['households']> = []
  for (const householdId of ids) {
    try {
      const r = await evaluateHouseholdPush({ householdId, sinceIso: now.toISOString(), now })
      households.push({
        householdId,
        status: r.status,
        ...(r.sent !== undefined ? { sent: r.sent } : {}),
      })
    } catch {
      households.push({ householdId, status: 'query_error' })
    }
  }
  return { status: 'ok', households }
}
