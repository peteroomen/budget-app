const { test } = require('node:test')
const assert = require('node:assert/strict')
const { dashboardFromSnapshot } = require('../src/lib/finance/dashboard-calc.ts')
const { budgetsWithActuals, capTargets } = require('../src/lib/finance/budget-calc.ts')
const { fixedCostsSummary } = require('../src/lib/finance/recurring-calc.ts')

const groceries = { id: 'g', name: 'Groceries', type: 'expense', color: null }
const pay = { id: 'p', name: 'Income', type: 'income', color: null }
const saving = { id: 's', name: 'Savings Transfer', type: 'transfer', color: null }
let n = 0
const tx = (amount, category, extra = {}) => ({
  id: String(++n),
  account_id: 'anz',
  date: '2026-11-10',
  amount_cents: amount,
  category_id: category?.id ?? null,
  category,
  merchant_name: category ? 'SHOP' : null,
  description: 'raw',
  notes: null,
  is_recurring: false,
  ...extra,
})
const snapshot = {
  household: { id: 'h', name: 'H', expected_monthly_income_cents: 500000 },
  categories: [groceries, pay, saving],
  budgets: [{ id: 'b', household_id: 'h', category_id: 'g', amount_cents: 80000 }],
  bankLinks: [],
  transactions: [
    tx(-90000, groceries, { is_recurring: true }),
    tx(5000, groceries), // refund
    tx(400000, pay),
    tx(-100000, saving, { is_recurring: true }), // transfer: never spend or fixed cost
    tx(-700, null), // uncategorised spend
  ],
}

test('pure calculators agree on spend, refunds, transfers and caps', () => {
  const d = dashboardFromSnapshot(snapshot, '2026-11')
  assert.equal(d.summary.spend_cents, 85700)
  assert.equal(d.summary.income_cents, 400000)
  assert.equal(d.summary.net_cents, 314300)
  assert.equal(d.summary.total_budgeted_cents, 80000)
  assert.deepEqual(
    d.byCategory.map((c) => [c.category_name, c.spend_cents]),
    [
      ['Groceries', 85000],
      ['Uncategorised', 700],
    ]
  )
  const budgets = budgetsWithActuals(snapshot)
  assert.equal(budgets.length, 1)
  assert.equal(budgets[0].actual_cents, 85000)
  assert.equal(budgets[0].budget.amount_cents, 80000)
  assert.deepEqual(capTargets(snapshot.categories, snapshot.budgets), [
    { id: 'g', name: 'Groceries', capCents: 80000 },
  ])
  assert.deepEqual(fixedCostsSummary(snapshot.transactions), {
    total_cents: 90000,
    merchant_count: 1,
  })
})

test('snapshotWith uses the injected client and fails loudly', async () => {
  const path = require('node:path')
  const serverPath = path.resolve('src/lib/supabase/server.ts')
  require.cache[serverPath] = {
    id: serverPath,
    filename: serverPath,
    loaded: true,
    exports: { createClient: async () => assert.fail('cookie client must not be used') },
  }
  const { snapshotWith } = require('../src/lib/queries/financial-snapshot.ts')
  const calls = []
  const client = (result) => ({
    rpc: async (name, params) => {
      calls.push([name, params])
      return result
    },
  })
  assert.equal(await snapshotWith(client({ data: snapshot, error: null }), 'a', 'b'), snapshot)
  assert.deepEqual(calls[0], ['financial_snapshot', { p_from: 'a', p_to: 'b' }])
  await assert.rejects(snapshotWith(client({ data: null, error: { message: 'x' } }), 'a', 'b'))
  await assert.rejects(snapshotWith(client({ data: null, error: null }), 'a', 'b'))
})
