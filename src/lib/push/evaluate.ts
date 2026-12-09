import { classifyEvents, type ClassifyOptions } from './classify'
import { classifyFocusEvents, type FocusEventInput } from './focus-events'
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
  /** Focus goals and accounts; focus events are evaluated when given. */
  focus?: Pick<FocusEventInput, 'goals' | 'accounts' | 'from'>
  /** The subset of new transactions that came from the bank feed. */
  newBankTransactionIds?: string[]
}

export interface EvaluateResult {
  events: number
  sent: number
  pruned: number
}

/** Of new events sharing a collapse key, keep only the last; the rest stay recorded. */
export function collapse(events: PushEvent[]): PushEvent[] {
  const lastIndex = new Map<string, number>()
  events.forEach((e, i) => {
    if (e.collapseKey) lastIndex.set(e.collapseKey, i)
  })
  return events.filter((e, i) => !e.collapseKey || lastIndex.get(e.collapseKey) === i)
}

export async function runPushEvaluation(opts: EvaluateOptions): Promise<EvaluateResult> {
  const now = opts.now ?? new Date()
  const candidates = classifyEvents(
    opts.snapshot,
    opts.newTransactionIds,
    now,
    opts.classifyOptions
  )
  if (opts.focus)
    candidates.push(
      ...classifyFocusEvents({
        ...opts.focus,
        snapshot: opts.snapshot,
        newBankTransactionIds: opts.newBankTransactionIds ?? [],
        now,
      })
    )
  if (candidates.length === 0) return { events: 0, sent: 0, pruned: 0 }

  const fresh = collapse(await opts.repo.newEvents(opts.householdId, candidates))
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
