import { z } from 'zod'
import { expenseCents } from '@/lib/finance/amounts'
import { latestBalance, reconcile } from '@/lib/finance/balances'
import type { FinancialTransaction } from '@/lib/queries/financial-snapshot'
import type { Account } from '@/types'
import { ToolError, defaultPeriod, money, monthsBack, monthsIn, resolvePeriod } from '../common'
import { coverageFor } from '../coverage'
import { resolveCategory } from './category'
import { defineTool } from './types'

const merchantKey = (t: FinancialTransaction) => t.merchant_name ?? t.description

function resolveAccount(accounts: Account[], input: string): Account {
  const q = input.trim().toLowerCase()
  const match = accounts.filter((a) => a.id === input || a.name.toLowerCase().includes(q))
  if (match.length === 1) return match[0]!
  throw new ToolError(match.length ? 'invalid_input' : 'not_found', 'Account not matched', {
    candidates: (match.length ? match : accounts).map((a) => a.name),
  })
}

export const searchTransactions = defineTool({
  name: 'search_transactions',
  title: 'Search transactions',
  description:
    'Find individual transactions by text, period, category, account, amount and direction. Removed bank rows never appear. Transfers are included and labelled unless include_transfers is false. remembered_category is what Tide gives future transactions with that merchant name.',
  inputSchema: {
    query: z
      .string()
      .max(100)
      .optional()
      .describe('Case-insensitive text in merchant or description'),
    month: z.string().optional(),
    from: z.string().optional().describe('YYYY-MM-DD; default 3 months ago'),
    to: z.string().optional(),
    category: z.string().max(100).optional().describe('Category name or id'),
    account: z.string().max(100).optional().describe('Account name or id'),
    min_abs_cents: z.number().int().min(0).optional(),
    max_abs_cents: z.number().int().min(0).optional(),
    direction: z.enum(['debit', 'credit']).optional(),
    include_transfers: z.boolean().optional().describe('default true'),
    uncategorised_only: z.boolean().optional(),
    limit: z.number().int().min(1).max(200).optional().describe('default 50'),
    cursor: z
      .string()
      .regex(/^\d{1,6}$/)
      .optional()
      .describe('next_cursor from a previous call'),
  },
  async run(args, { data, today }) {
    const period = resolvePeriod(args, 1461, defaultPeriod(3, today))
    const [snapshot, accounts, rules] = await Promise.all([
      data.snapshot(period.from, period.to),
      data.accounts(),
      data.shopRules(),
    ])
    const categoryNames = new Map(snapshot.categories.map((c) => [c.id, c.name]))
    const category = args.category ? resolveCategory(snapshot.categories, args.category) : null
    const account = args.account ? resolveAccount(accounts, args.account) : null
    const q = args.query?.trim().toLowerCase()
    const names = new Map(accounts.map((a) => [a.id, a.name]))
    const matched = snapshot.transactions.filter((t) => {
      const abs = Math.abs(t.amount_cents)
      return (
        (!q || `${t.merchant_name ?? ''} ${t.description}`.toLowerCase().includes(q)) &&
        (!category || t.category_id === category.id) &&
        (!account || t.account_id === account.id) &&
        (args.min_abs_cents === undefined || abs >= args.min_abs_cents) &&
        (args.max_abs_cents === undefined || abs <= args.max_abs_cents) &&
        (!args.direction ||
          (args.direction === 'debit' ? t.amount_cents < 0 : t.amount_cents > 0)) &&
        (args.include_transfers !== false || t.category?.type !== 'transfer') &&
        (!args.uncategorised_only || !t.category_id)
      )
    })
    const offset = Number(args.cursor ?? 0)
    const limit = args.limit ?? 50
    const page = matched.slice(offset, offset + limit)
    return {
      result: {
        period,
        total_matched: matched.length,
        transactions: page.map((t) => ({
          id: t.id,
          date: t.date,
          merchant: merchantKey(t),
          description: t.description,
          amount_cents: t.amount_cents,
          amount: money(t.amount_cents),
          category_id: t.category_id,
          category: t.category?.name ?? null,
          remembered_category: categoryNames.get(rules.get(t.merchant_name ?? '') ?? '') ?? null,
          category_type: t.category?.type ?? null,
          account: names.get(t.account_id) ?? null,
          is_recurring: t.is_recurring,
          source: (t as { source?: string | null }).source ?? null,
          note: t.notes,
        })),
        next_cursor: offset + limit < matched.length ? String(offset + limit) : null,
        coverage: await coverageFor(data, accounts, snapshot, period, today),
      },
      rows: page.length,
      logParams: {
        from: period.from,
        to: period.to,
        has_query: Boolean(q),
        category_id: category?.id ?? null,
        account_id: account?.id ?? null,
        direction: args.direction ?? null,
        limit,
        offset,
      },
    }
  },
})

export const getAccountActivity = defineTool({
  name: 'get_account_activity',
  title: 'Account activity',
  description:
    'Per account and month: money in and out (excluding transfers), transfers in and out, net movement and count; plus the latest recorded balance and balance reconciliation.',
  inputSchema: {
    month: z.string().optional(),
    from: z.string().optional().describe('YYYY-MM-DD; default 6 months ago'),
    to: z.string().optional(),
  },
  async run(args, { data, today }) {
    const period = resolvePeriod(args, 731, defaultPeriod(6, today))
    const [snapshot, accounts, balances] = await Promise.all([
      data.snapshot(period.from, period.to),
      data.accounts(),
      data.balances(),
    ])
    const spans = reconcile(
      balances.filter((b) => b.as_of_date >= period.from && b.as_of_date <= period.to),
      snapshot.transactions
    )
    const result = accounts.map((a) => {
      const rows = snapshot.transactions.filter((t) => t.account_id === a.id)
      const latest = latestBalance(balances.filter((b) => b.account_id === a.id))
      return {
        account_id: a.id,
        name: a.name,
        type: a.type,
        balance: latest
          ? {
              balance_cents: latest.balance_cents,
              balance: money(latest.balance_cents),
              available_cents: latest.available_cents,
              as_of: latest.as_of,
              source: latest.source === 'akahu' ? 'bank feed' : 'entered manually',
            }
          : null,
        months: monthsIn(period).map((m) => {
          const mt = rows.filter((t) => t.date.startsWith(m))
          const sum = (f: (t: FinancialTransaction) => boolean) =>
            mt.filter(f).reduce((s, t) => s + t.amount_cents, 0)
          const transfer = (t: FinancialTransaction) => t.category?.type === 'transfer'
          return {
            month: m,
            transaction_count: mt.length,
            money_in_cents: sum((t) => !transfer(t) && t.amount_cents > 0),
            money_out_cents: -sum((t) => !transfer(t) && t.amount_cents < 0),
            transfers_in_cents: sum((t) => transfer(t) && t.amount_cents > 0),
            transfers_out_cents: -sum((t) => transfer(t) && t.amount_cents < 0),
            net_cents: sum(() => true),
          }
        }),
        reconciliation: spans
          .filter((s) => s.account_id === a.id)
          .map((s) => ({
            from: s.from.as_of_date,
            to: s.to.as_of_date,
            status: s.status,
            unexplained_cents: s.unexplained_cents,
          })),
      }
    })
    return {
      result: {
        period,
        accounts: result,
        coverage: await coverageFor(data, accounts, snapshot, period, today, balances),
      },
      rows: result.length,
      logParams: { from: period.from, to: period.to },
    }
  },
})

export const getRecurringPayments = defineTool({
  name: 'get_recurring_payments',
  title: 'Recurring payments',
  description:
    'Payments flagged recurring in Tide (transfers excluded): typical amount, last payment, how many recent months they appeared, and which expected payments have not appeared yet this month.',
  inputSchema: {
    months: z
      .number()
      .int()
      .min(1)
      .max(12)
      .optional()
      .describe('Complete months to look back over; default 3'),
  },
  async run(args, { data, today }) {
    const n = args.months ?? 3
    const current = today.slice(0, 7)
    const firstComplete = monthsBack(current, n)
    const period = { from: `${firstComplete}-01`, to: today }
    const [snapshot, accounts] = await Promise.all([
      data.snapshot(period.from, period.to),
      data.accounts(),
    ])
    const complete = monthsIn(period).filter((m) => m < current)
    const names = new Map(accounts.map((a) => [a.id, a.name]))
    const groups = new Map<string, FinancialTransaction[]>()
    for (const t of snapshot.transactions) {
      if (!t.is_recurring || expenseCents(t.amount_cents, t.category?.type) <= 0) continue
      groups.set(merchantKey(t), [...(groups.get(merchantKey(t)) ?? []), t])
    }
    const payments = [...groups].map(([merchant, txs]) => {
      txs.sort((a, b) => a.date.localeCompare(b.date))
      const last = txs[txs.length - 1]!
      const seen = new Set(txs.map((t) => t.date.slice(0, 7)))
      const monthsSeen = complete.filter((m) => seen.has(m)).length
      const expected = monthsSeen === complete.length
      return {
        merchant,
        category: last.category?.name ?? null,
        account: names.get(last.account_id) ?? null,
        occurrences: txs.length,
        average_cents: Math.round(txs.reduce((s, t) => s - t.amount_cents, 0) / txs.length),
        last_cents: -last.amount_cents,
        last_date: last.date,
        months_seen: monthsSeen,
        expected_this_month: expected,
        seen_this_month: seen.has(current),
        missing_this_month: expected && !seen.has(current),
      }
    })
    const completeSpend = snapshot.transactions
      .filter((t) => t.is_recurring && complete.includes(t.date.slice(0, 7)))
      .reduce((s, t) => s + Math.max(0, expenseCents(t.amount_cents, t.category?.type)), 0)
    const monthly = complete.length ? Math.round(completeSpend / complete.length) : 0
    return {
      result: {
        complete_months: complete,
        payments: payments.sort((a, b) => b.average_cents - a.average_cents),
        average_monthly_total_cents: monthly,
        average_monthly_total: money(monthly),
        note: 'Only payments flagged recurring in Tide are included; detection runs from the transactions page.',
        coverage: await coverageFor(data, accounts, snapshot, period, today),
      },
      rows: payments.length,
      logParams: { months: n },
    }
  },
})
