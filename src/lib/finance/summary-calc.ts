import { bankContext } from '@/lib/bank/status'
import { expenseCents, incomeCents } from '@/lib/finance/amounts'
import { focusMonthResults, type FocusMonthResult } from '@/lib/finance/focus-results'
import { accountMonths, unreliableMonths } from '@/lib/finance/month-coverage'
import { addMonths } from '@/lib/finance/months'
import { monthDateRange, formatMonthLabel, prevMonth, monthStatus, nzDate } from '@/lib/utils/month'
import type { FinancialSnapshot } from '@/lib/queries/financial-snapshot'
import type { Account, FocusGoal } from '@/types'

export interface CategorySummaryRow {
  name: string
  actual_cents: number
  budget_cents: number | null
}

export interface MerchantSummaryRow {
  merchant: string
  spend_cents: number
}

export interface NotedTransactionRow {
  date: string
  merchant: string
  amount_cents: number
  note: string
}

export interface SummaryContext {
  bankNotice?: string
  month: string
  monthLabel: string
  income_cents: number
  received_income_cents: number
  expected_income_cents: number | null
  spend_cents: number
  net_cents: number
  categories: CategorySummaryRow[]
  topMerchants: MerchantSummaryRow[]
  notedTransactions: NotedTransactionRow[]
  priorMonthSpend: number | null
  priorMonthLabel: string | null
  priorMonthCategories: CategorySummaryRow[] | null
  hasBudgets: boolean
  hasTransactions: boolean
  /** Each focus goal that judged the month, with its result. Empty without goals. */
  focusGoals: FocusMonthResult[]
}

/** Months before the recap month read to judge whether it is complete for focus goals. */
export const SUMMARY_FOCUS_LOOKBACK_MONTHS = 6

/** Goal rows and accounts for the recap's focus results (omit for no focus section). */
export interface SummaryFocusInput {
  goals: FocusGoal[]
  accounts: Account[]
}

function summaryFocus(
  snapshot: FinancialSnapshot,
  month: string,
  now: Date | undefined,
  focus: SummaryFocusInput | undefined
): FocusMonthResult[] {
  if (!focus?.goals.length) return []
  const today = nzDate(now)
  const { dateFrom, dateTo } = monthDateRange(month)
  // The dashboard's rule: closed, with data, and no account missing or partial. Partial
  // statements show against earlier months, so the snapshot should reach back this far.
  const from = `${addMonths(month, -SUMMARY_FOCUS_LOOKBACK_MONTHS)}-01`
  const unreliable = unreliableMonths(
    accountMonths(focus.accounts, snapshot, { from, to: dateTo }, today)
  )
  const hasData = snapshot.transactions.some((t) => t.date >= dateFrom && t.date <= dateTo)
  return focusMonthResults({
    goals: focus.goals,
    categories: snapshot.categories,
    transactions: snapshot.transactions,
    month,
    today,
    complete: month < today.slice(0, 7) && hasData && !unreliable.has(month),
  })
}

/**
 * Pure summary calculation. The snapshot must cover the prior month start
 * through the current month end — the range getSummaryContext fetches.
 */
export function summaryFromSnapshot(
  snapshot: FinancialSnapshot,
  month: string,
  now?: Date,
  focus?: SummaryFocusInput
): SummaryContext {
  const { dateFrom, dateTo } = monthDateRange(month)
  const prior = prevMonth(month)
  const { dateFrom: priorFrom, dateTo: priorTo } = monthDateRange(prior)
  const { transactions, budgets, household, categories: allCategories, bankLinks } = snapshot
  const expected_income_cents = household.expected_monthly_income_cents
  const status = monthStatus(month, now)
  const comparisonDay =
    status.status === 'in_progress' ? Math.min(status.dayOfMonth!, Number(priorTo.slice(8))) : null
  const priorCutoff =
    comparisonDay === null ? priorTo : `${prior}-${String(comparisonDay).padStart(2, '0')}`
  const currentCutoff =
    status.status === 'in_progress'
      ? `${month}-${String(status.dayOfMonth).padStart(2, '0')}`
      : dateTo
  const current = transactions.filter((t) => t.date >= dateFrom && t.date <= currentCutoff)
  const priorTxs = transactions.filter((t) => t.date >= priorFrom && t.date <= priorCutoff)

  if (current.length === 0) {
    return {
      month,
      bankNotice: bankContext(bankLinks),
      monthLabel: formatMonthLabel(month),
      income_cents: 0,
      received_income_cents: 0,
      expected_income_cents,
      spend_cents: 0,
      net_cents: 0,
      categories: [],
      topMerchants: [],
      notedTransactions: [],
      priorMonthSpend: null,
      priorMonthLabel: null,
      priorMonthCategories: null,
      hasBudgets: budgets.length > 0,
      hasTransactions: false,
      focusGoals: summaryFocus(snapshot, month, now, focus),
    }
  }

  // Totals — transfers excluded from both income + spend (internal money moves)
  let income_cents = 0
  let received_income_cents = 0
  let spend_cents = 0
  for (const t of current) {
    income_cents += incomeCents(t.amount_cents, t.category?.type)
    if (t.category?.type === 'income') received_income_cents += t.amount_cents
    spend_cents += expenseCents(t.amount_cents, t.category?.type)
  }

  // Category actuals (expenses only; transfers excluded)
  const actualMap = new Map<string, number>()
  const categoryNames = new Map<string, string>()
  for (const c of allCategories.filter((c) => c.type === 'expense')) {
    actualMap.set(c.id, 0)
    categoryNames.set(c.id, c.name)
  }
  for (const t of current) {
    const spend = expenseCents(t.amount_cents, t.category?.type)
    if (spend === 0) continue
    const key = t.category_id ?? '__uncategorised__'
    actualMap.set(key, (actualMap.get(key) ?? 0) + spend)
    if (t.category?.name) categoryNames.set(key, t.category.name)
  }
  if (actualMap.has('__uncategorised__')) categoryNames.set('__uncategorised__', 'Uncategorised')

  type BudgetRow = { category_id: string; amount_cents: number }
  const budgetMap = new Map<string, number>(
    (budgets as BudgetRow[]).map((b) => [b.category_id, b.amount_cents])
  )

  const categories: CategorySummaryRow[] = Array.from(actualMap.entries())
    .map(([id, actual_cents]) => ({
      name: categoryNames.get(id) ?? 'Unknown',
      actual_cents,
      budget_cents: budgetMap.get(id) ?? null,
    }))
    .sort((a, b) => b.actual_cents - a.actual_cents)

  // Top 5 merchants (expenses only; transfers excluded)
  const merchantMap = new Map<string, number>()
  for (const t of current) {
    const spend = expenseCents(t.amount_cents, t.category?.type)
    if (spend === 0) continue
    const key = t.merchant_name ?? t.description
    merchantMap.set(key, (merchantMap.get(key) ?? 0) + spend)
  }
  const topMerchants: MerchantSummaryRow[] = Array.from(merchantMap.entries())
    .map(([merchant, spend_cents]) => ({ merchant, spend_cents }))
    .sort((a, b) => b.spend_cents - a.spend_cents)
    .slice(0, 5)

  // Noted transactions — surface verbatim notes
  const notedTransactions: NotedTransactionRow[] = current
    .filter((t) => t.notes !== null && t.notes.trim().length > 0)
    .map((t) => ({
      date: t.date,
      merchant: t.merchant_name ?? t.description,
      amount_cents: t.amount_cents,
      note: t.notes!.trim(),
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .slice(0, 30)

  // Prior month
  let priorMonthSpend: number | null = null
  let priorMonthCategories: CategorySummaryRow[] | null = null

  if (priorTxs.length > 0) {
    priorMonthSpend = 0
    const priorActualMap = new Map<string, number>()
    const priorNames = new Map<string, string>()

    for (const t of priorTxs) {
      const spend = expenseCents(t.amount_cents, t.category?.type)
      if (spend !== 0) {
        priorMonthSpend += spend
        const key = t.category_id ?? '__uncategorised__'
        priorActualMap.set(key, (priorActualMap.get(key) ?? 0) + spend)
        if (t.category?.name) priorNames.set(key, t.category.name)
      }
    }
    if (priorActualMap.has('__uncategorised__'))
      priorNames.set('__uncategorised__', 'Uncategorised')

    priorMonthCategories = Array.from(priorActualMap.entries())
      .map(([id, actual_cents]) => ({
        name: priorNames.get(id) ?? 'Unknown',
        actual_cents,
        budget_cents: null,
      }))
      .sort((a, b) => b.actual_cents - a.actual_cents)
  }

  return {
    month,
    bankNotice: bankContext(bankLinks),
    monthLabel: formatMonthLabel(month),
    income_cents,
    received_income_cents,
    expected_income_cents,
    spend_cents,
    net_cents: income_cents - spend_cents,
    categories,
    topMerchants,
    notedTransactions,
    priorMonthSpend,
    priorMonthLabel:
      priorTxs.length > 0
        ? `${formatMonthLabel(prior)}${comparisonDay === null ? '' : ` through day ${comparisonDay}`}`
        : null,
    priorMonthCategories,
    hasBudgets: budgets.length > 0,
    hasTransactions: true,
    focusGoals: summaryFocus(snapshot, month, now, focus),
  }
}

export function buildSummaryPrompt(ctx: SummaryContext, now?: Date): string {
  const fmt = (cents: number) =>
    new Intl.NumberFormat('en-NZ', {
      style: 'currency',
      currency: 'NZD',
      minimumFractionDigits: 2,
    }).format(cents / 100)

  const status = monthStatus(ctx.month, now)
  const statusLine =
    status.status === 'in_progress'
      ? `Income status: month in progress (day ${status.dayOfMonth} of ${status.daysInMonth})`
      : status.status === 'closed'
        ? `Income status: month closed`
        : `Income status: future month (not yet started)`

  const lines: string[] = [
    `Month: ${ctx.monthLabel}`,
    statusLine,
    ctx.bankNotice ?? '',
    'Expense credits reduce spend; income debits reduce income. Uncategorised credits are provisional income and need classification. Compare elapsed periods only; do not infer full-month savings from partial data.',
    `Total income: ${fmt(ctx.income_cents)}`,
    `Total spend: ${fmt(ctx.spend_cents)}`,
    `Net: ${fmt(Math.abs(ctx.net_cents))} ${ctx.net_cents >= 0 ? 'saved' : 'deficit'}`,
  ]

  if (ctx.expected_income_cents !== null) {
    const gap = ctx.expected_income_cents - ctx.received_income_cents

    if (status.status === 'in_progress') {
      if (gap > 0) {
        lines.push(
          `Expected income: ${fmt(ctx.expected_income_cents)} — ${fmt(ctx.received_income_cents)} received so far in income categories. Pending: ${fmt(gap)} still expected before month end (treat as on-track unless there is a reason it won't arrive).`
        )
      } else if (gap < 0) {
        lines.push(
          `Expected income: ${fmt(ctx.expected_income_cents)} — ${fmt(ctx.received_income_cents)} received in income categories (${fmt(Math.abs(gap))} above plan so far).`
        )
      } else {
        lines.push(
          `Expected income: ${fmt(ctx.expected_income_cents)} — fully received so far this month.`
        )
      }
    } else if (status.status === 'closed') {
      if (gap > 0) {
        lines.push(
          `Expected income: ${fmt(ctx.expected_income_cents)} — ${fmt(ctx.received_income_cents)} received in income categories. Shortfall: ${fmt(gap)} (income came in below plan — flag this).`
        )
      } else {
        lines.push(
          `Expected income: ${fmt(ctx.expected_income_cents)} — ${fmt(ctx.received_income_cents)} received in income categories. Plan was met.`
        )
      }
    } else {
      lines.push(
        `Expected income: ${fmt(ctx.expected_income_cents)} — none received (month has not started).`
      )
    }
  }

  lines.push(
    '',
    'Spending by category (budget figures are current standing caps that apply to every',
    'month, not figures set for this month alone — describe them as the cap, not as what',
    'was budgeted at the time):'
  )

  for (const c of ctx.categories) {
    if (c.budget_cents !== null) {
      const diff = c.actual_cents - c.budget_cents
      const diffLabel =
        diff > 0 ? `${fmt(diff)} over budget` : `${fmt(Math.abs(diff))} under budget`
      lines.push(
        `- ${c.name}: ${fmt(c.actual_cents)} (budget: ${fmt(c.budget_cents)} — ${diffLabel})`
      )
    } else {
      lines.push(`- ${c.name}: ${fmt(c.actual_cents)} (no budget set)`)
    }
  }

  if (ctx.topMerchants.length > 0) {
    lines.push('', 'Top merchants by spend:')
    ctx.topMerchants.forEach((m, i) => {
      lines.push(`${i + 1}. ${m.merchant} — ${fmt(m.spend_cents)}`)
    })
  }

  if (ctx.priorMonthSpend !== null && ctx.priorMonthLabel) {
    lines.push(
      '',
      `Prior month (${ctx.priorMonthLabel}):`,
      `Total spend: ${fmt(ctx.priorMonthSpend)}`
    )
    if (ctx.priorMonthCategories && ctx.priorMonthCategories.length > 0) {
      lines.push('Spending by category:')
      for (const c of ctx.priorMonthCategories) {
        lines.push(`- ${c.name}: ${fmt(c.actual_cents)}`)
      }
    }
  }

  if (ctx.notedTransactions.length > 0) {
    lines.push(
      '',
      `Transactions with notes (${ctx.monthLabel}) — user-supplied context. Use these to inform notablePatterns or spendNote; do not invent commentary about un-noted transactions:`
    )
    for (const n of ctx.notedTransactions) {
      const sign = n.amount_cents < 0 ? '-' : '+'
      lines.push(
        `- ${n.date}, ${n.merchant}, ${sign}${fmt(Math.abs(n.amount_cents))}, note: ${n.note}`
      )
    }
  }

  lines.push(...focusPromptLines(ctx.focusGoals, fmt))

  lines.push(
    '',
    'Return ONLY a JSON object (no markdown fences, no other text) with exactly this structure:',
    '{',
    '  "headline": "One sentence overall take including total spend amount",',
    '  "spendNote": "2-3 sentences about total spend, vs budget if budgets are set, and overall financial health",',
    '  "overBudgetCategories": [{ "category": "Name", "note": "1 sentence" }],',
    '  "biggestMerchantNote": "1 sentence about the top merchant or null",',
    '  "vsLastMonthNote": "1-2 sentences comparing to prior month or null if no prior data",',
    '  "notablePatterns": ["2-3 short observations"],',
    `  "focusNote": ${ctx.focusGoals.length ? '"1-2 sentences per focus goal: the result vs target and vs the old normal, and whether the month is complete"' : 'null'}`,
    '}'
  )

  return lines.join('\n')
}

const RESULT_LABEL: Record<FocusMonthResult['result'], string> = {
  under_target: 'under target',
  over_target: 'over target',
  in_progress: 'month in progress, not a result yet',
  incomplete: 'incomplete data, not a result',
}

/** The recap's focus goal lines: one per goal that judged the month. */
function focusPromptLines(goals: FocusMonthResult[], fmt: (cents: number) => string): string[] {
  if (!goals.length) return []
  const vs = (cents: number, what: string) =>
    `${fmt(Math.abs(cents))} ${cents > 0 ? 'above' : 'below'} ${what}`
  return [
    '',
    'Focus goals (categories the household chose to cut back on; the old normal is the median month before the goal). Mention progress on each in focusNote. Only a complete, closed month is a result: never call an in-progress or incomplete month under target, a win or a saving. If a target looks too easy or too hard, suggest a figure in words only.',
    ...goals.map(
      (g) =>
        `- ${g.category}: ${fmt(g.actual_cents)} vs target ${fmt(g.target_cents)} (${vs(g.vs_target_cents, 'target')}) and old normal ${fmt(g.baseline_cents)} (${vs(g.vs_baseline_cents, 'old normal')}); goal since ${g.started_on}; ${RESULT_LABEL[g.result]}`
    ),
  ]
}
