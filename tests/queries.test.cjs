const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const e = { id: 'expense', name: 'Groceries', type: 'expense', color: null }
const refund = { id: 'refund', name: 'Refund only', type: 'expense', color: null }
const salary = { id: 'income', name: 'Income', type: 'income', color: null }
const transfer = { id: 'transfer', name: 'Transfer', type: 'transfer', color: null }
let txId = 0
const tx = (amount, category, date = '2026-05-01') => ({
  id: String(++txId),
  account_id: 'anz',
  date,
  amount_cents: amount,
  category_id: category?.id ?? null,
  category,
  merchant_name: category?.name ?? 'Unknown',
  description: 'Fixture',
  notes: null,
  is_recurring: category === e,
})
const rows = [
  ...Array.from({ length: 1200 }, () => tx(-100, e)),
  tx(30000, e),
  tx(2000, refund),
  tx(200000, salary),
  tx(-10000, salary),
  tx(-500, null),
  tx(1000, null),
  tx(-50000, transfer),
  tx(50000, transfer),
  tx(-900, e, '2026-04-01'),
  tx(200, e, '2026-04-02'),
]
let failed = false
let bankLinks = []
const snapshotPath = path.resolve('src/lib/queries/financial-snapshot.ts')
require.cache[snapshotPath] = {
  id: snapshotPath,
  filename: snapshotPath,
  loaded: true,
  exports: {
    getFinancialSnapshot: async (from, to) => {
      if (failed) throw new Error('Financial data is unavailable')
      return {
        bankLinks,
        household: { id: 'house', name: 'Fixture', expected_monthly_income_cents: 200000 },
        categories: [e, refund, salary, transfer],
        budgets: [
          { category_id: e.id, amount_cents: 50000 },
          { category_id: refund.id, amount_cents: 0 },
        ],
        transactions: rows.filter((t) => t.date >= from && t.date <= to),
      }
    },
  },
}
// Focus goals and accounts are read with the session client too: stub them the same way.
let focusRows = []
const mock = (file, exports) => {
  const p = path.resolve(file)
  require.cache[p] = { id: p, filename: p, loaded: true, exports }
}
mock('src/lib/queries/focus.ts', { getFocusGoals: async () => focusRows })
mock('src/lib/queries/accounts.ts', {
  getAccounts: async () => [{ id: 'anz', name: 'ANZ', type: 'spending' }],
})
const { getDashboardData } = require('../src/lib/queries/dashboard.ts')
const { getBudgetsWithActuals } = require('../src/lib/queries/budgets.ts')
const { getSummaryContext } = require('../src/lib/queries/summary.ts')
const { getChatContext, formatChatContext } = require('../src/lib/queries/chat-context.ts')
const { getFixedCostsSummary } = require('../src/lib/queries/recurring.ts')

test('dashboard, budgets, recap and chat agree beyond 1000 transactions, including refunds', async () => {
  const [dash, budgets, summary, chat, fixed] = await Promise.all([
    getDashboardData('2026-05'),
    getBudgetsWithActuals('2026-05'),
    getSummaryContext('2026-05'),
    getChatContext('2026-05'),
    getFixedCostsSummary('2026-05'),
  ])
  assert.equal(dash.transactionCount, 1208)
  assert.equal(dash.summary.spend_cents, 88500)
  assert.equal(dash.summary.income_cents, 191000)
  assert.equal(dash.summary.received_income_cents, 190000)
  assert.equal(dash.summary.net_cents, 102500)
  assert.equal(dash.summary.total_budgeted_cents, 50000)
  assert.equal(summary.spend_cents, dash.summary.spend_cents)
  assert.equal(summary.income_cents, dash.summary.income_cents)
  assert.equal(summary.priorMonthSpend, 700)
  assert.equal(budgets.find((b) => b.category.id === e.id).actual_cents, 90000)
  assert.equal(budgets.find((b) => b.category.id === refund.id).actual_cents, -2000)
  assert.equal(
    chat.budgetsVsActual.reduce((s, b) => s + b.actual_cents, 0),
    88500
  )
  assert.equal(chat.receivedIncomeCents, 190000)
  assert.equal(fixed.total_cents, 90000)
  assert.match(formatChatContext(chat), /Refund only: budget \$0.00 \| spent -\$20.00/)
})
test('a failed snapshot propagates instead of appearing as an empty healthy month', async () => {
  failed = true
  try {
    for (const query of [
      getDashboardData,
      getBudgetsWithActuals,
      getSummaryContext,
      getChatContext,
      getFixedCostsSummary,
    ])
      await assert.rejects(query('2026-05'), /unavailable/)
  } finally {
    failed = false
  }
})

test('recap and chat receive stale-feed warnings from their financial snapshot', async () => {
  bankLinks = [{ name: 'ANZ', enabled: false, cutover_date: '2026-05-01' }]
  try {
    const { buildSummaryPrompt } = require('../src/lib/queries/summary.ts')
    assert.match(
      buildSummaryPrompt(await getSummaryContext('2026-05')),
      /Do not interpret low spending/
    )
    assert.match(formatChatContext(await getChatContext('2026-05')), /ANZ: Paused/)
  } finally {
    bankLinks = []
  }
})

const focusGoal = (extra = {}) => ({
  id: 'goal-1',
  household_id: 'house',
  category_id: e.id,
  baseline_cents: 100000,
  baseline_months: ['2026-03', '2026-04'],
  target_cents: 80000,
  style: 'lumpy',
  started_on: '2026-05-01',
  ended_on: null,
  created_by: 'u',
  created_at: '2026-05-01T00:00:00Z',
  ...extra,
})

test('recap: focus goal results are in the data and the prompt, and a partial month is no win', async () => {
  const { buildSummaryPrompt } = require('../src/lib/queries/summary.ts')
  assert.deepEqual((await getSummaryContext('2026-05')).focusGoals, [])
  assert.doesNotMatch(buildSummaryPrompt(await getSummaryContext('2026-05')), /Focus goals/)
  focusRows = [focusGoal()]
  try {
    const ctx = await getSummaryContext('2026-05')
    const [groceries] = ctx.focusGoals
    assert.equal(groceries.category, 'Groceries')
    assert.equal(groceries.actual_cents, 90000)
    assert.equal(groceries.vs_target_cents, 10000)
    assert.equal(groceries.vs_baseline_cents, -10000)
    // Every May row is on the 1st: the statement looks partial, so this is not a result.
    assert.equal(groceries.complete, false)
    assert.equal(groceries.result, 'incomplete')
    const prompt = buildSummaryPrompt(ctx)
    assert.match(prompt, /Focus goals/)
    assert.match(
      prompt,
      /- Groceries: \$900\.00 vs target \$800\.00 .*incomplete data, not a result/
    )
    assert.match(prompt, /"focusNote": "1-2 sentences per focus goal/)
  } finally {
    focusRows = []
  }
})

test('chat: the focus block appears for active goals, says when data is stale, and is omitted without goals', async () => {
  const { currentMonth } = require('../src/lib/utils/month.ts')
  const month = currentMonth()
  const without = await getChatContext(month)
  assert.equal(without.focus, null)
  assert.doesNotMatch(formatChatContext(without), /Focus goals/)
  focusRows = [focusGoal()]
  try {
    const ctx = await getChatContext(month)
    assert.ok(ctx.focus && 'view' in ctx.focus)
    const text = formatChatContext(ctx)
    assert.match(text, /## Focus goals/)
    assert.match(text, /### Groceries \(lumpy: big shops \+ top-ups\)/)
    assert.match(
      text,
      /Old normal \$1,000\/month \(median of 2026-03, 2026-04\)\. Target \$800\/month/
    )
    // The fixture's latest transaction is in May: months old, so pace is withheld.
    assert.match(text, /Data to 2026-05-01 \(\d+ days before today\): STALE/)
    assert.match(text, /pace withheld \(stale data\)/)
    // An ended goal is not shown.
    focusRows = [focusGoal({ ended_on: '2026-06-01' })]
    assert.doesNotMatch(formatChatContext(await getChatContext(month)), /Focus goals/)
  } finally {
    focusRows = []
  }
})
