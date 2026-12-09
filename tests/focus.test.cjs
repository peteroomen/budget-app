const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  focusBaseline,
  focusBaselineWindow,
  defaultFocusTarget,
  defaultFocusStyle,
} = require('../src/lib/finance/focus-baseline.ts')
const {
  activeFocusGoals,
  focusStartOptions,
  goalOnDate,
  goalsForMonth,
  isGoalActiveOn,
} = require('../src/lib/finance/focus-goals.ts')
const { accountMonths } = require('../src/lib/mcp/coverage.ts')
const { accountMonths: sharedAccountMonths } = require('../src/lib/finance/month-coverage.ts')

const TODAY = '2026-12-09'
const accounts = [{ id: 'acc', name: 'Shared Spending' }]
const groceries = { id: 'c-groc', type: 'expense' }
const other = { id: 'c-other', type: 'expense' }
const transfer = { id: 'c-tfr', type: 'transfer' }
const tx = (date, amount, category) => ({
  account_id: 'acc',
  date,
  amount_cents: amount,
  category_id: category.id,
  category: { type: category.type },
})
const day = (m, d) => `${m}-${String(d).padStart(2, '0')}`

/** A busy account: one small purchase a day, so missing days show up as partial months. */
function busyMonth(month, lastDay = 28) {
  const rows = []
  for (let d = 1; d <= lastDay; d++) rows.push(tx(day(month, d), -1000, other))
  return rows
}

function fixture() {
  const rows = []
  const groceriesByMonth = {
    '2026-03': 50000, // complete but older than the 6 most recent complete months
    '2026-04': 200000,
    '2026-05': 250000,
    '2026-06': 300000,
    '2026-07': 310000,
    '2026-08': 320000,
    '2026-11': 400000,
  }
  for (const m of ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']) {
    rows.push(...busyMonth(m))
  }
  for (const m of ['2026-07', '2026-08', '2026-11']) rows.push(...busyMonth(m))
  // 2026-09: no transactions at all (missing statement, a gap).
  // 2026-10: statement stops on the 14th (partial), with a huge groceries month that must not count.
  rows.push(...busyMonth('2026-10', 14), tx('2026-10-05', -900000, groceries))
  // 2026-12: the current month is in progress and never counts.
  rows.push(...busyMonth('2026-12', 8), tx('2026-12-02', -990000, groceries))
  for (const [m, cents] of Object.entries(groceriesByMonth))
    rows.push(tx(day(m, 10), -cents, groceries))
  return rows
}

test('baseline: median of the last 6 complete months, skipping partial, gap and current months', () => {
  const result = focusBaseline({
    categoryId: groceries.id,
    accounts,
    transactions: fixture(),
    startOn: TODAY,
    today: TODAY,
  })
  assert.equal(result.error, null)
  assert.deepEqual(result.data.months, [
    '2026-04',
    '2026-05',
    '2026-06',
    '2026-07',
    '2026-08',
    '2026-11',
  ])
  assert.deepEqual(result.data.monthly_cents, [200000, 250000, 300000, 310000, 320000, 400000])
  assert.equal(result.data.baseline_cents, 305000) // (300,000 + 310,000) / 2
  assert.deepEqual(result.data.skipped_months, ['2026-09', '2026-10'])
})

test('baseline: starting on the 1st of next month uses the same closed months', () => {
  const args = { categoryId: groceries.id, accounts, transactions: fixture(), today: TODAY }
  const now = focusBaseline({ ...args, startOn: TODAY })
  const later = focusBaseline({ ...args, startOn: focusStartOptions(TODAY).nextMonth })
  assert.deepEqual(later, now)
  assert.deepEqual(focusStartOptions(TODAY), { today: TODAY, nextMonth: '2027-01-01' })
  assert.deepEqual(focusStartOptions('2026-12-31').nextMonth, '2027-01-01')
  assert.deepEqual(focusBaselineWindow(TODAY), { from: '2025-12-01', to: TODAY })
})

test('baseline: fewer than 3 complete months asks for a manual baseline', () => {
  const rows = [
    ...busyMonth('2026-10'),
    ...busyMonth('2026-11'),
    ...busyMonth('2026-12', 8),
    tx('2026-10-03', -300000, groceries),
    tx('2026-11-03', -300000, groceries),
  ]
  const result = focusBaseline({
    categoryId: groceries.id,
    accounts,
    transactions: rows,
    startOn: TODAY,
    today: TODAY,
  })
  assert.equal(result.data, null)
  assert.match(result.error, /Only 2 complete months.*Enter a baseline manually/)
  assert.deepEqual(result.months, ['2026-10', '2026-11'])

  // Complete months with no spend in the category cannot make a baseline either.
  const empty = focusBaseline({
    categoryId: 'c-none',
    accounts,
    transactions: fixture(),
    startOn: TODAY,
    today: TODAY,
  })
  assert.equal(empty.data, null)
  assert.match(empty.error, /No spending/)
})

test('baseline: refunds reduce spend and transfers are ignored', () => {
  const rows = []
  for (const m of ['2026-09', '2026-10', '2026-11']) {
    rows.push(...busyMonth(m), tx(day(m, 3), -300000, groceries))
    // A transfer between own accounts on the same account and day: never spending.
    rows.push(tx(day(m, 4), -500000, transfer), tx(day(m, 4), 500000, transfer))
  }
  rows.push(tx('2026-10-20', 40000, groceries)) // refund in October
  rows.push(...busyMonth('2026-12', 8))
  const result = focusBaseline({
    categoryId: groceries.id,
    accounts,
    transactions: rows,
    startOn: TODAY,
    today: TODAY,
  })
  assert.deepEqual(result.data.monthly_cents, [300000, 260000, 300000])
  assert.equal(result.data.baseline_cents, 300000)
  // Asking for the transfer category itself finds no spending.
  const tfr = focusBaseline({
    categoryId: transfer.id,
    accounts,
    transactions: rows,
    startOn: TODAY,
    today: TODAY,
  })
  assert.match(tfr.error, /No spending/)
})

test('default target: 85% of baseline rounded down to $100; default style', () => {
  assert.equal(defaultFocusTarget(306800), 260000) // $3,068 → $2,600 (Groceries)
  assert.equal(defaultFocusTarget(124800), 100000) // $1,248 → $1,000 (Shopping)
  assert.equal(defaultFocusTarget(84500), 70000) // $845 → $700 (Dining & Takeaways)
  assert.equal(defaultFocusTarget(200000), 170000) // an exact $100 multiple is kept
  assert.equal(defaultFocusTarget(5000), 4250) // under $100: 85%, never $0
  assert.ok(Number.isInteger(defaultFocusTarget(319022)))
  assert.equal(defaultFocusStyle('Groceries'), 'lumpy')
  assert.equal(defaultFocusStyle(' groceries '), 'lumpy')
  assert.equal(defaultFocusStyle('Shopping'), 'one_off')
  assert.equal(defaultFocusStyle('Dining & Takeaways'), 'one_off')
})

test('target change versioning: a past date reads the row that was active then', () => {
  const g = (id, started_on, ended_on, target_cents, category_id = 'c-groc') => ({
    id,
    category_id,
    started_on,
    ended_on,
    target_cents,
    created_at: `${started_on}T00:00:00Z`,
  })
  const goals = [
    g('v1', '2026-12-09', '2027-02-10', 260000),
    g('v2', '2027-02-10', null, 240000),
    g('shop', '2027-01-01', null, 100000, 'c-shop'),
    g('never', '2027-03-01', '2027-03-01', 50000, 'c-dine'), // ended before it started
  ]
  assert.equal(goalOnDate(goals, 'c-groc', '2026-12-08'), null)
  assert.equal(goalOnDate(goals, 'c-groc', '2026-12-09').id, 'v1')
  assert.equal(goalOnDate(goals, 'c-groc', '2027-02-09').id, 'v1')
  assert.equal(goalOnDate(goals, 'c-groc', '2027-02-10').id, 'v2') // ended_on is exclusive
  assert.equal(goalOnDate(goals, 'c-groc', '2030-01-01').id, 'v2')
  assert.equal(goalOnDate(goals, 'c-dine', '2027-03-01'), null)
  assert.equal(isGoalActiveOn(goals[0], '2027-02-10'), false)

  const ids = (month) =>
    goalsForMonth(goals, month)
      .map((x) => x.id)
      .sort()
  assert.deepEqual(ids('2026-11'), [])
  assert.deepEqual(ids('2026-12'), ['v1'])
  assert.deepEqual(ids('2027-01'), ['shop', 'v1'])
  assert.deepEqual(ids('2027-02'), ['shop', 'v2']) // changed mid-month: the new target judges it
  assert.deepEqual(ids('2027-03'), ['shop', 'v2'])
  assert.deepEqual(
    activeFocusGoals(goals).map((x) => x.id),
    ['v2', 'shop']
  )
})

test('month coverage moved to finance: the MCP export is the same function', () => {
  assert.equal(accountMonths, sharedAccountMonths)
  const [a] = sharedAccountMonths(
    accounts,
    { transactions: fixture() },
    focusBaselineWindow(TODAY),
    TODAY
  )
  assert.deepEqual(a.gapMonths, ['2026-09'])
  assert.deepEqual(
    a.partialMonths.map((p) => p.month),
    ['2026-10']
  )
})
