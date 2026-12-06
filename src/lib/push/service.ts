import { createClient } from '@supabase/supabase-js'
import { monthDateRange, nzDate, prevMonth } from '@/lib/utils/month'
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
  const from = monthDateRange(prevMonth(today.slice(0, 7))).dateFrom
  const { data: snap, error } = await db.rpc('household_financial_snapshot', {
    p_household_id: params.householdId,
    p_from: from,
    p_to: today,
  })
  if (error || !snap) return { status: 'snapshot_error' }

  const { data: recent, error: rErr } = await db
    .from('transactions')
    .select('id, accounts!inner(household_id)')
    .eq('accounts.household_id', params.householdId)
    .is('bank_removed_at', null)
    .gte('created_at', params.sinceIso)
  if (rErr) return { status: 'query_error' }
  const newTransactionIds = (recent ?? []).map((r) => r.id as string)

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
    now,
    ...(params.classifyOptions ? { classifyOptions: params.classifyOptions } : {}),
  })
  return { status: 'ok', ...result }
}
