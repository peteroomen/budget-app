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

// ---------------------------------------------------------------------------------------------
// PR 2: dashboard section (focus-calc, focus-view, one-offs)
// ---------------------------------------------------------------------------------------------

const calc = require('../src/lib/finance/focus-calc.ts')
const { focusSectionView, focusSnapshotFrom } = require('../src/lib/finance/focus-view.ts')
const sharedOneOffs = require('../src/lib/finance/one-offs.ts')
const mcpCategory = require('../src/lib/mcp/tools/category.ts')

const shop = (date, amount, merchant = 'SHOP', category = groceries, account = 'acc') => ({
  id: `${date}-${merchant}-${amount}`,
  account_id: account,
  date,
  amount_cents: amount,
  merchant_name: merchant,
  description: merchant,
  notes: null,
  category_id: category.id,
  is_recurring: false,
  category: { type: category.type },
})

test('pace: measured to data through, not today; a stale feed reads as waiting', () => {
  const base = { targetCents: 260000, spentCents: 9300, month: '2026-12', today: TODAY }
  const pace = calc.paceFor({ ...base, through: '2026-12-07' })
  assert.equal(pace.day, 7)
  assert.equal(pace.pace_cents, Math.round((260000 * 7) / 31))
  assert.equal(pace.delta_cents, 9300 - 58710) // under pace by $494 (the plan's figure)
  assert.equal(pace.state, 'under')
  assert.equal(calc.paceBadge(pace), 'accent')
  // Not measured to today (day 9) when the data stops on the 7th.
  assert.notEqual(pace.pace_cents, Math.round((260000 * 9) / 31))

  assert.equal(calc.paceFor({ ...base, through: '2026-12-06' }).state, 'under') // 3 days: fresh
  const stale = calc.paceFor({ ...base, through: '2026-12-05' }) // 4 days old
  assert.equal(stale.state, 'waiting')
  assert.equal(calc.paceBadge(stale), 'outline')
  assert.equal(calc.paceFor({ ...base, through: null }).state, 'waiting')

  const over = (spent) => calc.paceFor({ ...base, spentCents: spent, through: '2026-12-07' })
  assert.equal(calc.paceBadge(over(58710 + 5000)), 'warn') // about 9% over
  assert.equal(calc.paceBadge(over(Math.floor(58710 * 1.15))), 'warn') // just under 15%
  assert.equal(calc.paceBadge(over(Math.ceil(58710 * 1.15) + 1)), 'danger') // past 15%
  assert.equal(calc.paceBadge(over(Math.round(58710 * 1.2))), 'danger')
  // Data only to last month: day 0, nothing is due yet.
  assert.equal(calc.paceFor({ ...base, spentCents: 0, through: '2026-11-30' }).pace_cents, 0)
})

test('data through: latest spending-account transaction, never after today', () => {
  const accts = [
    { id: 'spend', type: 'spending' },
    { id: 'save', type: 'saving' },
  ]
  const rows = [
    { account_id: 'spend', date: '2026-12-07' },
    { account_id: 'save', date: '2026-12-08' }, // savings interest doesn't count
    { account_id: 'spend', date: '2026-12-25' }, // future-dated: ignored
  ]
  assert.equal(calc.dataThrough(accts, rows, TODAY), '2026-12-07')
  // No account marked spending: all accounts count.
  assert.equal(calc.dataThrough([{ id: 'save', type: 'saving' }], rows, TODAY), '2026-12-08')
  assert.equal(calc.dataThrough(accts, [], TODAY), null)
})

test('left to spend: per week with many, one and no days left, and when over', () => {
  const args = { targetCents: 260000, spentCents: 9300, month: '2026-12' }
  const many = calc.leftToSpend({ ...args, through: '2026-12-07' })
  assert.equal(many.remaining_cents, 250700)
  assert.equal(many.days_left, 24)
  assert.equal(many.per_week_cents, Math.round((250700 * 7) / 24)) // about $731 a week
  const one = calc.leftToSpend({ ...args, through: '2026-12-30' })
  assert.equal(one.days_left, 1)
  assert.equal(one.per_week_cents, 250700 * 7)
  const none = calc.leftToSpend({ ...args, through: '2026-12-31' })
  assert.equal(none.days_left, 0)
  assert.equal(none.per_week_cents, null)
  const over = calc.leftToSpend({ ...args, spentCents: 270000, through: '2026-12-20' })
  assert.equal(over.remaining_cents, -10000)
  assert.equal(over.over_cents, 10000)
  assert.equal(over.per_week_cents, null)
  const exact = calc.leftToSpend({ ...args, spentCents: 260000, through: '2026-12-20' })
  assert.equal(exact.per_week_cents, 0)
})

test('rolling 28 days crosses the month boundary: the 30 Nov stock-up counts in December', () => {
  const rows = [
    shop('2026-11-09', -50000), // 29 days before 7 Dec: outside
    shop('2026-11-10', -1000), // first day of the window
    shop('2026-11-30', -130996, 'COSTCO WHS A'),
    shop('2026-11-30', -44712, 'PAK N SAVE C'),
    shop('2026-12-03', -9300, 'WOOLWORTHS N'),
    shop('2026-12-08', -7000), // after data through
  ]
  const args = {
    transactions: rows,
    categoryId: groceries.id,
    through: '2026-12-07',
    baselineCents: 306800,
  }
  const r = calc.rolling28(args)
  assert.equal(r.from, '2026-11-10')
  assert.equal(r.spent_cents, 1000 + 130996 + 44712 + 9300)
  assert.equal(r.normal_cents, Math.round((306800 * 28) / 30.4))
  assert.ok(Math.abs(r.change_ratio - (r.spent_cents / r.normal_cents - 1)) < 1e-9)
  assert.equal(r.incomplete, false)
  assert.equal(calc.rolling28({ ...args, incompleteMonths: new Set(['2026-11']) }).incomplete, true)
})

test('monthly series and the 3-month average skip incomplete months', () => {
  const rows = []
  for (const [m, cents] of [
    ['2026-07', 300000],
    ['2026-08', 310000],
    ['2026-09', 320000],
    ['2026-10', 900000],
    ['2026-11', 363900],
    ['2026-12', 9300],
  ])
    rows.push(shop(`${m}-10`, -cents))
  const series = calc.monthlySeries({
    transactions: rows,
    categoryId: groceries.id,
    from: '2026-06',
    to: '2026-12',
    today: TODAY,
    unreliable: new Set(['2026-10']),
  })
  assert.deepEqual(
    series.map((p) => [p.month, p.complete]),
    [
      ['2026-06', false], // no data at all
      ['2026-07', true],
      ['2026-08', true],
      ['2026-09', true],
      ['2026-10', false], // partial statement
      ['2026-11', true],
      ['2026-12', false], // in progress
    ]
  )
  const avg = calc.threeMonthAverage(series, '2026-12', 306800)
  assert.deepEqual(avg.months, ['2026-08', '2026-09', '2026-11'])
  assert.equal(avg.average_cents, Math.round((310000 + 320000 + 363900) / 3))
  assert.equal(calc.threeMonthAverage(series, '2026-07', 306800), null)
})

test('week to date: Monday start, crossing a month boundary, a short first week', () => {
  const rows = [
    shop('2026-11-29', -5000), // Sunday: the previous week
    shop('2026-11-30', -130996), // Monday 30 Nov
    shop('2026-12-02', -8600),
    shop('2026-12-07', -4000), // Monday 7 Dec
    shop('2026-12-09', -2500),
  ]
  const args = {
    transactions: rows,
    categoryId: groceries.id,
    month: '2026-12',
    targetCents: 260000,
  }
  const wed = calc.weekToDate({ ...args, through: '2026-12-09' })
  assert.equal(wed.from, '2026-12-07')
  assert.equal(wed.spent_cents, 6500)
  assert.equal(wed.guide_cents, Math.round((260000 * 7) / 31)) // $587
  const cross = calc.weekToDate({ ...args, through: '2026-12-02' })
  assert.equal(cross.from, '2026-11-30')
  assert.equal(cross.spent_cents, 130996 + 8600)
  assert.equal(cross.guide_cents, Math.round((260000 * 7) / 31)) // December's target and length
  const monday = calc.weekToDate({ ...args, through: '2026-12-07' })
  assert.equal(monday.from, '2026-12-07')
  assert.equal(monday.spent_cents, 4000)
  // Goal started Wednesday 9 Dec: the first week runs Wednesday to Sunday, 5 days of guide.
  const first = calc.weekToDate({ ...args, through: '2026-12-09', startedOn: '2026-12-09' })
  assert.equal(first.from, '2026-12-09')
  assert.equal(first.spent_cents, 2500)
  assert.equal(first.guide_days, 5)
  assert.equal(first.guide_cents, Math.round((260000 * 5) / 31))
  // Data doesn't reach the start yet: the whole week so far, with a full guide.
  const early = calc.weekToDate({ ...args, through: '2026-12-08', startedOn: '2026-12-09' })
  assert.equal(early.from, '2026-12-07')
  assert.equal(early.guide_days, 7)
  assert.equal(calc.mondayOf('2026-12-13'), '2026-12-07') // Sunday belongs to its week
})

test("classifyShops: November's Costco and Pak'nSave shops are big, Woolworths runs top-ups", () => {
  // Baseline months: Woolworths runs (~$61), small shops (~$17) and a few big shops.
  const baseline = []
  for (let i = 0; i < 13; i++) baseline.push({ amount_cents: -(5500 + i * 100) })
  for (let i = 0; i < 14; i++) baseline.push({ amount_cents: -(1500 + i * 30) })
  baseline.push({ amount_cents: -75000 }, { amount_cents: -60000 }, { amount_cents: -45000 })
  const nov = [
    shop('2026-11-30', -130996, 'COSTCO WHS A'),
    shop('2026-11-16', -75220, 'PAK N SAVE C'),
    shop('2026-11-30', -44712, 'PAK N SAVE CLARENCE'),
    shop('2026-11-12', -18777, 'WOOLWORTHS N'),
    shop('2026-11-20', -15080, 'WOOLWORTHS NZ'),
    shop('2026-11-24', -8600, 'WOOLWORTHS N'),
    shop('2026-11-25', 2000, 'WOOLWORTHS N'), // a refund is neither
  ]
  const result = calc.classifyShops(nov, baseline)
  assert.equal(result.threshold_cents, 20000) // the $200 floor beats 2.5 × the median
  assert.deepEqual(
    result.big.map((t) => t.amount_cents),
    [-130996, -75220, -44712]
  )
  assert.deepEqual(
    result.top_ups.map((t) => t.amount_cents),
    [-18777, -15080, -8600]
  )
  // No baseline months (a manual baseline): the $200 floor alone.
  assert.equal(calc.classifyShops(nov, []).threshold_cents, 20000)
  // A higher baseline median lifts the threshold above $200.
  assert.equal(calc.classifyShops(nov, [{ amount_cents: -12000 }]).threshold_cents, 30000)
  assert.deepEqual(calc.bigShopDays(result.big), [
    { date: '2026-11-16', cents: 75220 },
    { date: '2026-11-30', cents: 175708 }, // $1,757 of payday stock-up
  ])
})

const goalRow = (over) => ({
  id: 'g1',
  household_id: 'h',
  category_id: groceries.id,
  baseline_cents: 306800,
  baseline_months: ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-11'],
  target_cents: 260000,
  style: 'lumpy',
  started_on: '2026-12-09',
  ended_on: null,
  created_by: 'u',
  created_at: '2026-12-09T01:00:00Z',
  ...over,
})
const point = (month, spent, complete = true) => ({ month, spent_cents: spent, complete })

test('saved vs old normal: start month in full, can go negative, future goals ignored', () => {
  const series = new Map([
    [
      groceries.id,
      [
        point('2026-09', 500000), // before the goal: never counted
        point('2026-10', 290000), // the start month counts in full
        point('2026-11', 380000),
        point('2026-12', 300000, false), // incomplete: skipped
        point('2027-01', 100000, false), // the month in progress
      ],
    ],
    ['c-shop', [point('2026-11', 90000), point('2026-12', 90000)]],
  ])
  const goals = [
    goalRow({ started_on: '2026-10-20' }),
    goalRow({ id: 's', category_id: 'c-shop', baseline_cents: 124800, started_on: '2027-02-01' }),
  ]
  const saved = calc.savedVsBaseline({ goals, seriesByCategory: series, today: '2027-01-10' })
  assert.equal(saved.total_cents, 306800 - 290000 + (306800 - 380000)) // above the old normal
  assert.ok(saved.total_cents < 0)
  assert.deepEqual(
    saved.counted.map((c) => c.month),
    ['2026-10', '2026-11']
  )
  assert.deepEqual(saved.skipped, [{ category_id: groceries.id, month: '2026-12' }])
  assert.equal(saved.first_result_on, null)

  const fresh = calc.savedVsBaseline({
    goals: [goalRow()],
    seriesByCategory: new Map([[groceries.id, [point('2026-12', 9300, false)]]]),
    today: TODAY,
  })
  assert.equal(fresh.total_cents, 0)
  assert.equal(fresh.first_result_on, '2027-01-01')
})

test('step-down: 2 complete months under target, rounded up to $50; never on incomplete data', () => {
  const targetFor = (m) => (m >= '2026-12' ? 260000 : null)
  const args = { targetFor, currentTargetCents: 260000, currentMonth: '2027-02' }
  const series = [point('2026-12', 231020), point('2027-01', 240010)]
  assert.deepEqual(calc.stepDownSuggestion({ ...args, series }), {
    suggested_cents: 245000,
    months: ['2026-12', '2027-01'],
  })
  const incomplete = [point('2026-12', 231020), point('2027-01', 240010, false)]
  assert.equal(calc.stepDownSuggestion({ ...args, series: incomplete }), null)
  const oneOver = [point('2026-12', 270000), point('2027-01', 240010)]
  assert.equal(calc.stepDownSuggestion({ ...args, series: oneOver }), null)
  const roundsToTarget = [point('2026-12', 200000), point('2027-01', 259990)]
  assert.equal(calc.stepDownSuggestion({ ...args, series: roundsToTarget }), null)
  // The goal judged only one of the two months.
  assert.equal(calc.stepDownSuggestion({ ...args, currentMonth: '2027-01', series }), null)
})

test('focus spend: refunds reduce it, transfers and other categories are ignored', () => {
  const rows = [
    shop('2026-12-02', -20000),
    shop('2026-12-03', 3000), // refund
    shop('2026-12-04', -50000, 'TRANSFER', transfer),
    { ...shop('2026-12-05', -40000), category: { type: 'transfer' } }, // transfer-typed row
    shop('2026-12-06', -7000, 'CAFE', other),
  ]
  assert.equal(calc.categorySpend(rows, groceries.id, '2026-12-01', '2026-12-31'), 17000)
  assert.deepEqual(
    calc.categoryDebits(rows, groceries.id, '2026-12-01', '2026-12-31').map((t) => t.amount_cents),
    [-20000]
  )
})

test('one-off rule moved to finance: the MCP tool uses the same function and rule', () => {
  assert.equal(mcpCategory.oneOffs, sharedOneOffs.oneOffs)
  assert.equal(mcpCategory.ONE_OFF_RULE, sharedOneOffs.ONE_OFF_RULE)
  const target = [shop('2026-12-01', -63800, 'SPOTLIGHT'), shop('2026-12-02', -5000, 'KMART')]
  const found = sharedOneOffs.oneOffs(target, [4000, 5000, 6000], 124800, new Set())
  assert.equal(found.threshold_cents, 31200) // 25% of $1,248 beats 3 × $50
  assert.deepEqual(
    found.items.map((t) => t.merchant_name),
    ['SPOTLIGHT']
  )
  assert.equal(sharedOneOffs.oneOffs(target, [4000], null, new Set(['SPOTLIGHT'])).items.length, 0)
})

function sectionFixture() {
  const accts = [{ id: 'acc', name: 'Spending', type: 'spending' }]
  const busy = (m, last) => busyMonth(m, last).map((r) => shop(r.date, r.amount_cents, 'X', other))
  const rows = []
  for (const m of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
    // Woolworths top-ups early in each month (before the 4-week window on 7 Dec).
    rows.push(...busy(m), ...[1, 2, 3, 4].map((d) => shop(day(m, d), -6000, 'WOOLWORTHS N')))
  rows.push(...busy('2026-12', 7))
  rows.push(shop('2026-11-30', -130996, 'COSTCO WHS A'), shop('2026-11-30', -44712, 'PAK N SAVE'))
  rows.push(shop('2026-12-07', -9300, 'WOOLWORTHS N'))
  rows.push(shop('2026-12-05', -63800, 'SPOTLIGHT', { id: 'c-shop', type: 'expense' }))
  const snapshot = {
    transactions: rows,
    categories: [
      { id: groceries.id, name: 'Groceries', color: null },
      { id: 'c-shop', name: 'Shopping', color: null },
    ],
  }
  return { accounts: accts, snapshot }
}

test('section view: current, past, before the first goal, upcoming goals and the prompt', () => {
  const { accounts: accts, snapshot } = sectionFixture()
  const goals = [
    goalRow(),
    goalRow({
      id: 'shop',
      category_id: 'c-shop',
      baseline_cents: 124800,
      baseline_months: [],
      target_cents: 100000,
      style: 'one_off',
      started_on: '2027-01-01',
    }),
  ]
  const from = focusSnapshotFrom(goals, '2026-12')
  assert.equal(from, '2025-12-01')
  const view = (month, g = goals, today = TODAY) =>
    focusSectionView({ goals: g, accounts: accts, snapshot, month, today, from })

  const current = view('2026-12')
  assert.equal(current.kind, 'current')
  assert.equal(current.through, '2026-12-07')
  assert.equal(current.stale, false)
  assert.equal(current.saved.first_result_on, '2027-01-01')
  const [groc, shopping] = current.cards
  assert.equal(groc.category.name, 'Groceries')
  assert.equal(groc.spent_cents, 9300)
  assert.equal(groc.pace.state, 'under')
  assert.equal(groc.rolling.spent_cents, 130996 + 44712 + 9300)
  assert.deepEqual(groc.earlier_big_shops, [{ date: '2026-11-30', cents: 175708 }])
  assert.equal(groc.week.top_ups, 1)
  assert.equal(groc.one_offs, null)
  assert.equal(groc.step_down, null)
  assert.equal(groc.series[0].month, '2026-09') // 3 months before the start
  assert.equal(typeof groc.estimate_cents, 'number')
  // Shopping starts on 1 Jan: shown as upcoming, with this month's spend so far.
  assert.equal(shopping.upcoming, true)
  assert.equal(shopping.spent_cents, 63800)
  assert.equal(shopping.estimate_cents, null)

  // A stale feed: the waiting state, and no estimate.
  const stale = view('2026-12', goals, '2026-12-14')
  assert.equal(stale.stale, true)
  assert.equal(stale.cards[0].pace.state, 'waiting')
  assert.equal(stale.estimate_cents, null)

  assert.deepEqual(view('2026-11'), { kind: 'hidden' }) // before the first goal
  assert.deepEqual(view('2027-01'), { kind: 'hidden' }) // a future month
  const past = view('2026-12', goals, '2027-01-05')
  assert.equal(past.kind, 'past')
  assert.deepEqual(
    past.rows.map((r) => [r.category.name, r.spent_cents, r.complete]),
    [['Groceries', 9300, false]] // December's data stops on the 7th: incomplete, no "on target"
  )
  assert.deepEqual(view('2026-12', []), { kind: 'prompt' })
})
