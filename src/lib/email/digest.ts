import { bankWarnings } from '@/lib/bank/status'
import { budgetState } from '@/lib/finance/amounts'
import { focusWeeklyLines, type FocusWeekly } from '@/lib/finance/focus-weekly'
import { summaryFromSnapshot } from '@/lib/finance/summary-calc'
import { HOUSEHOLD_TIMEZONE, monthStatus, nzDate, prevMonth } from '@/lib/utils/month'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'

export const WEEKLY_SEND_WEEKDAY = 'Monday'
export const RECAP_DAYS = 7

export interface DigestCategory {
  name: string
  actual_cents: number
  cap_cents: number
  percent: number
  over: boolean
}

export interface WeeklyDigest {
  month: string
  monthLabel: string
  periodKey: string
  status: 'in_progress' | 'closed' | 'future'
  recap: boolean
  dayOfMonth: number | null
  daysInMonth: number
  income_cents: number
  spend_cents: number
  net_cents: number
  overCategories: DigestCategory[]
  approachingCategories: DigestCategory[]
  onTrackCount: number
  reviewCount: number
  bankWarnings: string[]
  hasTransactions: boolean
  /** Last week per focus category: the same figures as the `focus_weekly` push. */
  focus: FocusWeekly | null
}

export function monthOf(now: Date): string {
  return nzDate(now).slice(0, 7)
}

/** In the first RECAP_DAYS of a month the digest recaps the whole previous month. */
export function digestMonth(now: Date): string {
  const today = nzDate(now)
  const month = today.slice(0, 7)
  return Number(today.slice(8, 10)) <= RECAP_DAYS ? prevMonth(month) : month
}

/** ISO 8601 week key, e.g. 2026-W49. Used as the once-per-week dedupe key. */
export function isoWeekKey(dateStr: string): string {
  const parts = dateStr.split('-')
  const y = Number(parts[0])
  const m = Number(parts[1])
  const d = Number(parts[2])
  const date = new Date(Date.UTC(y, m - 1, d))
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

export function periodKeyFor(now: Date): string {
  return isoWeekKey(nzDate(now))
}

export function sendWeekday(now: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: HOUSEHOLD_TIMEZONE,
    weekday: 'long',
  }).format(now)
}

export function shouldSendToday(now: Date): boolean {
  return sendWeekday(now) === WEEKLY_SEND_WEEKDAY
}

export function buildWeeklyDigest(
  snapshot: FinancialSnapshot,
  now: Date,
  focus: FocusWeekly | null = null
): WeeklyDigest {
  const month = digestMonth(now)
  const ctx = summaryFromSnapshot(snapshot, month, now)
  const status = monthStatus(month, now)

  const overCategories: DigestCategory[] = []
  const approachingCategories: DigestCategory[] = []
  let onTrackCount = 0
  for (const c of ctx.categories) {
    if (c.budget_cents === null) continue
    const state = budgetState(c.actual_cents, c.budget_cents)
    const row: DigestCategory = {
      name: c.name,
      actual_cents: c.actual_cents,
      cap_cents: c.budget_cents,
      percent: state.percent ?? (c.actual_cents > 0 ? 100 : 0),
      over: state.over,
    }
    if (state.over) overCategories.push(row)
    else if (state.approaching) approachingCategories.push(row)
    else onTrackCount += 1
  }

  const reviewCount = snapshot.transactions.filter(
    (t) => t.category_id === null && t.date.slice(0, 7) === month
  ).length

  return {
    month,
    monthLabel: ctx.monthLabel,
    periodKey: periodKeyFor(now),
    status: status.status,
    recap: status.status === 'closed',
    dayOfMonth: status.dayOfMonth,
    daysInMonth: status.daysInMonth,
    income_cents: ctx.income_cents,
    spend_cents: ctx.spend_cents,
    net_cents: ctx.net_cents,
    overCategories,
    approachingCategories,
    onTrackCount,
    reviewCount,
    bankWarnings: bankWarnings(snapshot.bankLinks ?? [], now.getTime()),
    hasTransactions: ctx.hasTransactions,
    focus,
  }
}

function fmt(cents: number): string {
  return new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 2,
  }).format(cents / 100)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface RenderOptions {
  recipientName: string | null
  unsubscribeUrl: string
  appUrl: string
}

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

export function renderWeeklyEmail(digest: WeeklyDigest, opts: RenderOptions): RenderedEmail {
  const paceLine =
    digest.status === 'in_progress' && digest.dayOfMonth !== null
      ? `Day ${digest.dayOfMonth} of ${digest.daysInMonth}.`
      : digest.status === 'closed'
        ? `${digest.monthLabel} is closed.`
        : `${digest.monthLabel} has not started.`

  const netLabel = `${fmt(Math.abs(digest.net_cents))} ${digest.net_cents >= 0 ? 'saved' : 'over'}`
  const greeting = opts.recipientName ? `Hi ${opts.recipientName},` : 'Hi,'
  const heading = digest.recap ? 'Tide monthly recap' : 'Tide weekly update'
  const subject = `${heading} — ${digest.monthLabel}`

  const textLines: string[] = [
    greeting,
    '',
    `${digest.recap ? 'Recap' : 'Weekly update'} for ${digest.monthLabel}. ${paceLine}`,
    '',
    `Income: ${fmt(digest.income_cents)}`,
    `Spend: ${fmt(digest.spend_cents)}`,
    `Net: ${netLabel}`,
    '',
  ]

  if (digest.overCategories.length > 0) {
    textLines.push('Over cap:')
    for (const c of digest.overCategories) {
      textLines.push(`- ${c.name}: ${fmt(c.actual_cents)} of ${fmt(c.cap_cents)} (${c.percent}%)`)
    }
    textLines.push('')
  }
  if (digest.approachingCategories.length > 0) {
    textLines.push('Close to cap (80%+):')
    for (const c of digest.approachingCategories) {
      textLines.push(`- ${c.name}: ${fmt(c.actual_cents)} of ${fmt(c.cap_cents)} (${c.percent}%)`)
    }
    textLines.push('')
  }
  if (digest.overCategories.length === 0 && digest.approachingCategories.length === 0) {
    textLines.push('No category is over or near its cap.', '')
  }
  const focusLines = digest.focus ? focusWeeklyLines(digest.focus) : []
  if (focusLines.length > 0) {
    textLines.push('Focus, last week:')
    for (const line of focusLines) textLines.push(`- ${line}`)
    textLines.push('')
  }
  if (digest.reviewCount > 0) {
    textLines.push(`${digest.reviewCount} transaction(s) need a category.`, '')
  }
  if (digest.bankWarnings.length > 0) {
    textLines.push('Data freshness:')
    for (const w of digest.bankWarnings) textLines.push(`- ${w}`)
    textLines.push('')
  }
  textLines.push(`Open Tide: ${opts.appUrl}`, '', `Unsubscribe: ${opts.unsubscribeUrl}`)

  const catRows = (rows: DigestCategory[], label: string, color: string) =>
    rows.length === 0
      ? ''
      : `<tr><td style="padding:4px 0;color:#6b6b6b;font-size:13px">${label}</td></tr>` +
        rows
          .map(
            (c) =>
              `<tr><td style="padding:2px 0"><span style="color:${color}">●</span> ${escapeHtml(
                c.name
              )} — ${fmt(c.actual_cents)} of ${fmt(c.cap_cents)} (${c.percent}%)</td></tr>`
          )
          .join('')

  const warnBlock =
    digest.bankWarnings.length > 0
      ? `<div style="margin-top:16px;padding:10px 12px;background:#fdf3e3;border-radius:8px;font-size:13px">` +
        `<strong>Data freshness</strong><br/>${digest.bankWarnings
          .map((w) => escapeHtml(w))
          .join('<br/>')}</div>`
      : ''

  const focusBlock =
    focusLines.length > 0
      ? `<div style="margin-top:16px;padding:10px 12px;background:#eef4ef;border-radius:8px;font-size:14px">` +
        `<strong>Focus, last week</strong><br/>${focusLines.map((l) => escapeHtml(l)).join('<br/>')}</div>`
      : ''

  const reviewBlock =
    digest.reviewCount > 0
      ? `<p style="font-size:14px;margin:12px 0">${digest.reviewCount} transaction(s) need a category.</p>`
      : ''

  const allGood =
    digest.overCategories.length === 0 && digest.approachingCategories.length === 0
      ? `<p style="font-size:14px;color:#2f7a4f;margin:12px 0">No category is over or near its cap.</p>`
      : ''

  const html = `<!doctype html><html><body style="margin:0;background:#f6f5f2;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1c1c">
<div style="max-width:560px;margin:0 auto;padding:24px">
  <h1 style="font-size:20px;margin:0 0 4px">${heading}</h1>
  <p style="color:#6b6b6b;margin:0 0 16px;font-size:14px">${escapeHtml(digest.monthLabel)} · ${escapeHtml(paceLine)}</p>
  <p style="font-size:14px;margin:0 0 16px">${escapeHtml(greeting)}</p>
  <table style="width:100%;border-collapse:collapse;font-size:15px">
    <tr><td style="padding:6px 0">Income</td><td style="padding:6px 0;text-align:right;font-variant-numeric:tabular-nums">${fmt(digest.income_cents)}</td></tr>
    <tr><td style="padding:6px 0">Spend</td><td style="padding:6px 0;text-align:right;font-variant-numeric:tabular-nums">${fmt(digest.spend_cents)}</td></tr>
    <tr><td style="padding:6px 0;border-top:1px solid #e3e1db">Net</td><td style="padding:6px 0;text-align:right;border-top:1px solid #e3e1db;font-variant-numeric:tabular-nums">${netLabel}</td></tr>
  </table>
  ${allGood}
  <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px">
    ${catRows(digest.overCategories, 'Over cap', '#b5452f')}
    ${catRows(digest.approachingCategories, 'Close to cap (80%+)', '#b8860b')}
  </table>
  ${focusBlock}
  ${reviewBlock}
  ${warnBlock}
  <p style="margin-top:24px"><a href="${escapeHtml(opts.appUrl)}" style="background:#1c1c1c;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px">Open Tide</a></p>
  <p style="color:#9a988f;font-size:12px;margin-top:24px">You get this because weekly email is on in your Tide settings.<br/><a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#9a988f">Unsubscribe from weekly email</a></p>
</div>
</body></html>`

  return { subject, html, text: textLines.join('\n') }
}
