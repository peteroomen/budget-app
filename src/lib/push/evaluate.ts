import { classifyEvents, type ClassifyOptions } from './classify'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import type { PushEvent, PushSender, PushSubscriptionRecord } from './types'

export interface PushRepo {
  /** Insert candidates once (on conflict do nothing); return only the newly inserted ones. */
  newEvents(householdId: string, events: PushEvent[]): Promise<PushEvent[]>
  subscriptions(householdId: string): Promise<PushSubscriptionRecord[]>
  deleteSubscription(id: string): Promise<void>
}

export interface EvaluateOptions {
  repo: PushRepo
  send: PushSender
  householdId: string
  snapshot: FinancialSnapshot
  newTransactionIds: string[]
  now?: Date
  classifyOptions?: ClassifyOptions
}

export interface EvaluateResult {
  events: number
  sent: number
  pruned: number
}

export async function runPushEvaluation(opts: EvaluateOptions): Promise<EvaluateResult> {
  const now = opts.now ?? new Date()
  const candidates = classifyEvents(
    opts.snapshot,
    opts.newTransactionIds,
    now,
    opts.classifyOptions
  )
  if (candidates.length === 0) return { events: 0, sent: 0, pruned: 0 }

  const fresh = await opts.repo.newEvents(opts.householdId, candidates)
  if (fresh.length === 0) return { events: 0, sent: 0, pruned: 0 }

  const subs = await opts.repo.subscriptions(opts.householdId)
  let sent = 0
  let pruned = 0

  for (const sub of subs) {
    for (const ev of fresh) {
      const res = await opts.send(sub, { title: ev.title, body: ev.body, url: ev.url, tag: ev.tag })
      if (res.ok) {
        sent += 1
      } else if (res.gone) {
        await opts.repo.deleteSubscription(sub.id)
        pruned += 1
        break
      }
    }
  }

  return { events: fresh.length, sent, pruned }
}
