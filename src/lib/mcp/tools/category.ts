import { z } from 'zod'
import { budgetState, expenseCents } from '@/lib/finance/amounts'
import { merchantKey, ONE_OFF_RULE, oneOffs } from '@/lib/finance/one-offs'
import type { FinancialSnapshot, FinancialTransaction } from '@/lib/queries/financial-snapshot'
import type { Category } from '@/types'
import { categoryFocus, type CategoryFocus } from './category-focus'
import {
  ToolError,
  defaultPeriod,
  median,
  money,
  monthsBack,
  monthsIn,
  resolvePeriod,
} from '../common'
import { accountMonths, coverageFor, unreliableMonths } from '../coverage'
import { capsForMonth } from './budget'
import { defineTool } from './types'

export { ONE_OFF_RULE, oneOffs } from '@/lib/finance/one-offs'

export function resolveCategory(categories: Category[], input: string): Category {
  const q = input.trim().toLowerCase()
  const exact = categories.find((c) => c.id === input || c.name.toLowerCase() === q)
  if (exact) return exact
  const partial = categories.filter((c) => c.name.toLowerCase().includes(q))
  if (partial.length === 1) return partial[0]!
  const candidates = (partial.length ? partial : categories).map((c) => c.name)
  throw new ToolError(
    partial.length ? 'invalid_input' : 'not_found',
    partial.length ? 'More than one category matches' : 'No category matches',
    { candidates }
  )
}

function row(t: FinancialTransaction, accounts: Map<string, string>) {
  return {
    date: t.date,
    merchant: merchantKey(t),
    description: t.description,
    amount_cents: t.amount_cents,
    amount: money(t.amount_cents),
    account: accounts.get(t.account_id) ?? null,
    note: t.notes,
  }
}

function hasData(snapshot: FinancialSnapshot, month: string) {
  return snapshot.transactions.some((t) => t.date.startsWith(month))
}

export const getCategoryDetail = defineTool({
  name: 'get_category_detail',
  title: 'Category detail',
  description:
    'One category for a month or period: spend vs cap, merchant breakdown, largest transactions, one-off purchases and a baseline from earlier months. For a focus goal category, also the goal (target, old normal) and, for lumpy goals such as groceries, big shops vs top-ups. Answers questions like "how did we do on groceries last month?".',
  inputSchema: {
    category: z.string().min(1).max(100).describe('Category name or id'),
    month: z.string().optional().describe('YYYY-MM (or give from/to)'),
    from: z.string().optional(),
    to: z.string().optional(),
    compare_months: z
      .number()
      .int()
      .min(0)
      .max(12)
      .optional()
      .describe('Baseline months before the period; default 6'),
  },
  async run(args, { data, today }) {
    const period = resolvePeriod(args, 366)
    const compare = args.compare_months ?? 6
    const baseStart = `${monthsBack(period.from.slice(0, 7), compare)}-01`
    const [snapshot, accounts, goals] = await Promise.all([
      data.snapshot(baseStart, period.to),
      data.accounts(),
      data.focusGoals(),
    ])
    const category = resolveCategory(snapshot.categories, args.category)
    const accountNames = new Map(accounts.map((a) => [a.id, a.name]))
    const inCat = snapshot.transactions.filter((t) => t.category_id === category.id)
    const target = inCat.filter((t) => t.date >= period.from && t.date <= period.to)
    const amount = (t: FinancialTransaction) =>
      category.type === 'expense' ? expenseCents(t.amount_cents, 'expense') : t.amount_cents
    const actual = target.reduce((s, t) => s + amount(t), 0)

    const windowMonths = compare
      ? monthsIn({ from: baseStart, to: period.from }).filter((m) => m < period.from.slice(0, 7))
      : []
    const unreliable = unreliableMonths(
      accountMonths(accounts, snapshot, { from: baseStart, to: period.to }, today)
    )
    const baselineMonths = windowMonths.filter((m) => hasData(snapshot, m) && !unreliable.has(m))
    const baselineTx = inCat.filter((t) => baselineMonths.includes(t.date.slice(0, 7)))
    const monthly = baselineMonths.map((m) =>
      baselineTx.filter((t) => t.date.startsWith(m)).reduce((s, t) => s + amount(t), 0)
    )
    const avg = monthly.length
      ? Math.round(monthly.reduce((s, v) => s + v, 0) / monthly.length)
      : null
    const recurring = new Set(snapshot.transactions.filter((t) => t.is_recurring).map(merchantKey))
    const focus: CategoryFocus | null =
      category.type === 'expense'
        ? await categoryFocus({
            data,
            goals,
            category,
            period,
            snapshot,
            snapshotFrom: baseStart,
            target,
          })
        : null
    const allOneOffs = oneOffs(
      target,
      baselineTx.filter((t) => t.amount_cents < 0).map((t) => -t.amount_cents),
      avg,
      recurring
    )
    // A lumpy goal's big shops are routine shopping, reported under focus_goal.shops instead.
    const found = {
      ...allOneOffs,
      items: allOneOffs.items.filter((t) => !focus?.bigShopIds.has(t.id)),
    }

    const merchants = new Map<string, { spend_cents: number; transaction_count: number }>()
    for (const t of target) {
      const m = merchants.get(merchantKey(t)) ?? { spend_cents: 0, transaction_count: 0 }
      m.spend_cents += amount(t)
      m.transaction_count++
      merchants.set(merchantKey(t), m)
    }
    let cap = null
    if (args.month !== undefined && category.type === 'expense') {
      const capFor = await capsForMonth(data, args.month)
      const standing =
        snapshot.budgets.find((b) => b.category_id === category.id)?.amount_cents ?? null
      const { effective, ...view } = capFor(category.id, standing)
      const state = budgetState(actual, effective)
      cap = {
        ...view,
        remaining_cents: effective === null ? null : effective - actual,
        over: state.over,
        percent: state.percent,
      }
    }
    const oneOffTotal = found.items.reduce((s, t) => s + amount(t), 0)
    return {
      result: {
        category: { id: category.id, name: category.name, type: category.type },
        period,
        actual_cents: actual,
        actual: money(actual),
        transaction_count: target.length,
        cap,
        merchants: [...merchants]
          .sort((a, b) => b[1].spend_cents - a[1].spend_cents)
          .slice(0, 25)
          .map(([merchant, m]) => ({
            merchant,
            ...m,
            share: actual ? Math.round((m.spend_cents / actual) * 1000) / 1000 : null,
          })),
        largest: [...target]
          .sort((a, b) => a.amount_cents - b.amount_cents)
          .slice(0, 10)
          .map((t) => row(t, accountNames)),
        one_offs: {
          rule: ONE_OFF_RULE,
          threshold_cents: found.threshold_cents,
          items: found.items.map((t) => row(t, accountNames)),
          ...(focus?.lumpy
            ? {
                note: `${category.name} has a lumpy focus goal: big shops are routine, so they are reported under focus_goal.shops.big_shops and left out of one-offs.`,
              }
            : {}),
        },
        excluding_one_offs_cents: actual - oneOffTotal,
        baseline: {
          months_used: baselineMonths,
          skipped_months: windowMonths.filter((m) => !baselineMonths.includes(m)),
          monthly_cents: monthly,
          average_cents: avg,
          median_cents: median(monthly),
          note: 'Months with no transactions, or that look partial (missing statements), are left out of the baseline.',
        },
        ...(focus ? { focus_goal: focus.view(accountNames, row) } : {}),
        coverage: await coverageFor(data, accounts, snapshot, period, today),
      },
      rows: target.length,
      logParams: {
        category_id: category.id,
        from: period.from,
        to: period.to,
        compare_months: compare,
      },
    }
  },
})

export const getMerchantHistory = defineTool({
  name: 'get_merchant_history',
  title: 'Merchant history',
  description:
    'Spending at merchants whose name or description contains the given text: monthly totals, count, average purchase, first and last seen, categories.',
  inputSchema: {
    merchant: z.string().min(2).max(100).describe('Text to match, case-insensitive'),
    month: z.string().optional(),
    from: z.string().optional().describe('YYYY-MM-DD; default 12 months ago'),
    to: z.string().optional(),
  },
  async run(args, { data, today }) {
    const period = resolvePeriod(args, 731, defaultPeriod(12, today))
    const [snapshot, accounts] = await Promise.all([
      data.snapshot(period.from, period.to),
      data.accounts(),
    ])
    const q = args.merchant.trim().toLowerCase()
    const matched = snapshot.transactions.filter(
      (t) =>
        (t.merchant_name ?? '').toLowerCase().includes(q) || t.description.toLowerCase().includes(q)
    )
    const spending = matched.filter((t) => t.category?.type !== 'transfer')
    const debits = spending.filter((t) => t.amount_cents < 0)
    const keys = new Map<string, number>()
    const categories = new Map<string, number>()
    for (const t of matched) {
      keys.set(merchantKey(t), (keys.get(merchantKey(t)) ?? 0) + 1)
      const c = t.category?.name ?? 'Uncategorised'
      categories.set(c, (categories.get(c) ?? 0) + 1)
    }
    const total = spending.reduce((s, t) => s + expenseCents(t.amount_cents, t.category?.type), 0)
    const dates = matched.map((t) => t.date).sort()
    return {
      result: {
        period,
        matched_merchants: [...keys]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 20)
          .map(([merchant, count]) => ({ merchant, count })),
        transaction_count: matched.length,
        transfer_count: matched.length - spending.length,
        spend_cents: total,
        spend: money(total),
        average_purchase_cents: debits.length
          ? Math.round(debits.reduce((s, t) => s - t.amount_cents, 0) / debits.length)
          : null,
        first_seen: dates[0] ?? null,
        last_seen: dates[dates.length - 1] ?? null,
        by_month: monthsIn(period).map((m) => {
          const rows = spending.filter((t) => t.date.startsWith(m))
          return {
            month: m,
            count: rows.length,
            spend_cents: rows.reduce(
              (s, t) => s + expenseCents(t.amount_cents, t.category?.type),
              0
            ),
          }
        }),
        categories: Object.fromEntries(categories),
        coverage: await coverageFor(data, accounts, snapshot, period, today),
      },
      rows: matched.length,
      logParams: { from: period.from, to: period.to },
    }
  },
})
