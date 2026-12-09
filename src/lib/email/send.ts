import { dataThrough } from '@/lib/finance/focus-calc'
import { addDays } from '@/lib/bank/akahu'
import { focusWeeklySummary, type FocusWeekly } from '@/lib/finance/focus-weekly'
import { monthDateRange, nzDate, prevMonth } from '@/lib/utils/month'
import type { Account, FocusGoal } from '@/types'
import {
  buildWeeklyDigest,
  digestMonth,
  periodKeyFor,
  renderWeeklyEmail,
  shouldSendToday,
} from './digest'
import type { EmailSender } from './resend'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'

export interface WeeklyRecipient {
  userId: string
  email: string | null
  name: string | null
  optIn: boolean
  token: string
}

export interface SentRecipient {
  userId: string
  email: string
  ok: boolean
  error?: string
}

export interface RecordSendEntry {
  householdId: string
  periodKey: string
  recipients: SentRecipient[]
  status: string
  error?: string
}

export interface WeeklyEmailRepo {
  households(): Promise<string[]>
  sentStatus(householdId: string, periodKey: string): Promise<string | null>
  snapshot(householdId: string, from: string, to: string): Promise<FinancialSnapshot>
  recipients(householdId: string): Promise<WeeklyRecipient[]>
  recordSend(entry: RecordSendEntry): Promise<void>
  /** Focus goals and accounts for the Focus block; omit to leave the block out. */
  focus?(householdId: string): Promise<{ goals: FocusGoal[]; accounts: Account[] }>
}

export interface RunOptions {
  repo: WeeklyEmailRepo
  send: EmailSender
  appUrl: string
  now?: Date
  force?: boolean
}

export interface HouseholdResult {
  householdId: string
  status: string
  sent: number
  skipped: number
  error?: string
}

export interface RunResult {
  periodKey: string
  skippedWeekday: boolean
  households: HouseholdResult[]
}

const DONE = new Set(['sent', 'partial'])

export async function runWeeklyEmails(opts: RunOptions): Promise<RunResult> {
  const now = opts.now ?? new Date()
  const periodKey = periodKeyFor(now)

  if (!opts.force && !shouldSendToday(now)) {
    return { periodKey, skippedWeekday: true, households: [] }
  }

  const month = digestMonth(now)
  const to = monthDateRange(month).dateTo
  const from = monthDateRange(prevMonth(month)).dateFrom

  const households = await opts.repo.households()
  const results: HouseholdResult[] = []

  for (const householdId of households) {
    const prior = await opts.repo.sentStatus(householdId, periodKey)
    if (prior !== null && DONE.has(prior)) {
      results.push({ householdId, status: 'already_sent', sent: 0, skipped: 0 })
      continue
    }

    const recipients = await opts.repo.recipients(householdId)
    const eligible = recipients.filter((r) => r.optIn && r.email)
    if (eligible.length === 0) {
      results.push({ householdId, status: 'no_recipients', sent: 0, skipped: recipients.length })
      continue
    }

    let snapshot: FinancialSnapshot
    try {
      snapshot = await opts.repo.snapshot(householdId, from, to)
    } catch {
      results.push({
        householdId,
        status: 'snapshot_error',
        sent: 0,
        skipped: 0,
        error: 'snapshot',
      })
      continue
    }

    const digest = buildWeeklyDigest(snapshot, now, await focusFor(opts.repo, householdId, now))
    const sentRecipients: SentRecipient[] = []
    let sent = 0
    let anyError: string | undefined

    for (const r of eligible) {
      const unsubscribeUrl = `${opts.appUrl}/api/email/unsubscribe?token=${r.token}`
      const email = renderWeeklyEmail(digest, {
        recipientName: r.name,
        unsubscribeUrl,
        appUrl: opts.appUrl,
      })
      const res = await opts.send({
        to: r.email!,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      })
      sentRecipients.push({
        userId: r.userId,
        email: r.email!,
        ok: res.ok,
        ...(res.error ? { error: res.error } : {}),
      })
      if (res.ok) sent += 1
      else anyError = res.error
    }

    const status = sent === 0 ? 'error' : sent === eligible.length ? 'sent' : 'partial'
    await opts.repo.recordSend({
      householdId,
      periodKey,
      recipients: sentRecipients,
      status,
      ...(anyError ? { error: anyError } : {}),
    })
    results.push({
      householdId,
      status,
      sent,
      skipped: recipients.length - eligible.length,
      ...(anyError ? { error: anyError } : {}),
    })
  }

  return { periodKey, skippedWeekday: false, households: results }
}

/** Last week's focus figures, or null with no goals. A failure leaves the block out. */
async function focusFor(
  repo: WeeklyEmailRepo,
  householdId: string,
  now: Date
): Promise<FocusWeekly | null> {
  if (!repo.focus) return null
  try {
    const { goals, accounts } = await repo.focus(householdId)
    if (!goals.length) return null
    const today = nzDate(now)
    // From the baseline months (for the big-shop threshold) or two weeks back, if earlier.
    const starts = [
      addDays(today, -14),
      ...goals.map((g) => `${g.baseline_months[0] ?? '9999-12'}-01`),
    ]
    const from = starts.sort()[0]!
    const snap = await repo.snapshot(householdId, from, today)
    return focusWeeklySummary({
      goals,
      categories: snap.categories,
      transactions: snap.transactions,
      through: dataThrough(accounts, snap.transactions, today),
      today,
    })
  } catch {
    return null
  }
}
