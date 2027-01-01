import { z } from 'zod'
import { expenseCents } from '@/lib/finance/amounts'
import { dashboardFromSnapshot } from '@/lib/finance/dashboard-calc'
import { isValidMonth, monthStatus } from '@/lib/utils/month'
import { ToolError, money, monthsIn, resolvePeriod } from '../common'
import { accountMonths, coverageFor, unreliableMonths } from '../coverage'
import { defineTool } from './types'

export const getFinancialOverview = defineTool({
  name: 'get_financial_overview',
  title: 'Financial overview',
  description:
    'Month by month income, spending, net and savings rate, using the same rules as the Tide dashboard: transfers excluded, refunds reduce spending, uncategorised credits shown as provisional income. Use for "how are our finances going?".',
  inputSchema: {
    from_month: z.string().describe('YYYY-MM'),
    to_month: z.string().describe('YYYY-MM, at most 24 months after from_month'),
  },
  async run({ from_month, to_month }, { data, today }) {
    if (!isValidMonth(from_month) || !isValidMonth(to_month))
      throw new ToolError('invalid_input', 'Months must be YYYY-MM')
    const period = resolvePeriod({ from: `${from_month}-01`, to: `${to_month}-01` }, 800)
    const months = monthsIn(period)
    if (months.length > 24) throw new ToolError('invalid_range', 'At most 24 months')
    const last = months[months.length - 1]!
    const range = { from: `${months[0]}-01`, to: resolvePeriod({ month: last }, 31).to }
    const [snapshot, accounts] = await Promise.all([
      data.snapshot(range.from, range.to),
      data.accounts(),
    ])
    const unreliable = unreliableMonths(accountMonths(accounts, snapshot, range, today))
    const rows = months.map((month) => {
      const txs = snapshot.transactions.filter((t) => t.date.startsWith(month))
      const d = dashboardFromSnapshot({ ...snapshot, transactions: txs }, month)
      const s = d.summary
      return {
        month,
        status: monthStatus(month, new Date(`${today}T00:00:00Z`)).status,
        transaction_count: txs.length,
        income_cents: s.income_cents,
        received_income_cents: s.received_income_cents,
        provisional_income_cents: s.income_cents - s.received_income_cents,
        expected_income_cents: s.expected_income_cents,
        spend_cents: s.spend_cents,
        net_cents: s.net_cents,
        savings_rate:
          s.income_cents > 0 ? Math.round((s.net_cents / s.income_cents) * 1000) / 1000 : null,
        uncategorised_count: txs.filter((t) => !t.category_id).length,
        possibly_incomplete: unreliable.has(month),
        spend: money(s.spend_cents),
        net: money(s.net_cents),
      }
    })
    const complete = rows.filter(
      (r) => r.status === 'closed' && r.transaction_count > 0 && !r.possibly_incomplete
    )
    const sum = (k: 'income_cents' | 'spend_cents' | 'net_cents') =>
      complete.reduce((s, r) => s + r[k], 0)
    const categories = new Map<string, number>()
    for (const t of snapshot.transactions) {
      const spend = expenseCents(t.amount_cents, t.category?.type)
      if (spend)
        categories.set(
          t.category?.name ?? 'Uncategorised',
          (categories.get(t.category?.name ?? 'Uncategorised') ?? 0) + spend
        )
    }
    return {
      result: {
        months: rows,
        complete_closed_months: {
          count: complete.length,
          income_cents: sum('income_cents'),
          spend_cents: sum('spend_cents'),
          net_cents: sum('net_cents'),
          average_spend_cents: complete.length
            ? Math.round(sum('spend_cents') / complete.length)
            : null,
          average_net_cents: complete.length
            ? Math.round(sum('net_cents') / complete.length)
            : null,
        },
        top_categories: [...categories]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([category, spend_cents]) => ({ category, spend_cents, spend: money(spend_cents) })),
        coverage: await coverageFor(data, accounts, snapshot, range, today),
      },
      rows: rows.length,
      logParams: { from_month, to_month },
    }
  },
})

export const getSpendingByCategory = defineTool({
  name: 'get_spending_by_category',
  title: 'Spending by category',
  description:
    'Expense spending per category for a period (transfers excluded; refunds reduce the category). Optionally split by month.',
  inputSchema: {
    month: z.string().optional().describe('YYYY-MM (or give from/to)'),
    from: z.string().optional().describe('YYYY-MM-DD'),
    to: z.string().optional().describe('YYYY-MM-DD'),
    group_by: z.enum(['total', 'month']).optional().describe('default total'),
  },
  async run(args, { data, today }) {
    const period = resolvePeriod(args, 731)
    const [snapshot, accounts] = await Promise.all([
      data.snapshot(period.from, period.to),
      data.accounts(),
    ])
    const byCat = new Map<
      string,
      {
        category_id: string | null
        category: string
        spend_cents: number
        refund_cents: number
        transaction_count: number
        months: Map<string, number>
      }
    >()
    let total = 0
    for (const t of snapshot.transactions) {
      const spend = expenseCents(t.amount_cents, t.category?.type)
      if (spend === 0) continue
      const key = t.category_id ?? 'uncategorised'
      const row = byCat.get(key) ?? {
        category_id: t.category_id,
        category: t.category?.name ?? 'Uncategorised',
        spend_cents: 0,
        refund_cents: 0,
        transaction_count: 0,
        months: new Map(),
      }
      row.spend_cents += spend
      if (spend < 0) row.refund_cents -= spend
      row.transaction_count++
      const m = t.date.slice(0, 7)
      row.months.set(m, (row.months.get(m) ?? 0) + spend)
      byCat.set(key, row)
      total += spend
    }
    const categories = [...byCat.values()]
      .sort((a, b) => b.spend_cents - a.spend_cents)
      .map(({ months, ...r }) => ({
        ...r,
        spend: money(r.spend_cents),
        share: total > 0 ? Math.round((r.spend_cents / total) * 1000) / 1000 : null,
        ...(args.group_by === 'month'
          ? {
              by_month: monthsIn(period).map((m) => ({
                month: m,
                spend_cents: months.get(m) ?? 0,
              })),
            }
          : {}),
      }))
    return {
      result: {
        period,
        total_spend_cents: total,
        total_spend: money(total),
        categories,
        coverage: await coverageFor(data, accounts, snapshot, period, today),
      },
      rows: categories.length,
      logParams: { from: period.from, to: period.to, group_by: args.group_by ?? 'total' },
    }
  },
})
