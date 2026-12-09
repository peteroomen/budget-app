const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  rollingMean,
  weeklyBuckets,
  brandBreakdown,
  habitStats,
  completeWeeks,
} = require('../src/lib/finance/focus-detail.ts')
const {
  focusDetailView,
  detailSnapshotFrom,
  goalStarts,
  latestGoalRow,
} = require('../src/lib/finance/focus-detail-view.ts')

const TODAY = '2026-12-09'
const groceries = { id: 'c-groc', type: 'expense' }
const shopping = { id: 'c-shop', type: 'expense' }
const other = { id: 'c-other', type: 'expense' }
const transfer = { id: 'c-tfr', type: 'transfer' }
let seq = 0
const tx = (date, amount, merchant, category, extra = {}) => ({
  id: `t${seq++}`,
  account_id: 'acc',
  date,
  amount_cents: amount,
  merchant_name: merchant,
  description: merchant,
  notes: null,
  category_id: category.id,
  is_recurring: false,
  category: { type: category.type },
  ...extra,
})
const day = (m, d) => `${m}-${String(d).padStart(2, '0')}`
const goal = (over = {}) => ({
  id: 'g1',
  household_id: 'h',
  category_id: 'c-groc',
  baseline_cents: 306800,
  baseline_months: ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'],
  target_cents: 260000,
  style: 'lumpy',
  started_on: '2026-12-01',
  ended_on: null,
  created_by: 'u',
  created_at: '2026-12-01T00:00:00Z',
  ...over,
})

// --- rolling averages -------------------------------------------------------------------

test('rollingMean: trailing window, skips unknown slots, needs minPoints', () => {
  assert.deepEqual(rollingMean([100, 200, 300, 400], 3), [null, null, 200, 300])
  assert.deepEqual(rollingMean([100, 200, 300, 400], 3, 2), [null, 150, 200, 300])
  // An incomplete month gets no mean itself and is left out of its neighbours' windows.
  assert.deepEqual(rollingMean([100, null, 300, 400], 3, 2), [null, null, 200, 350])
  assert.deepEqual(rollingMean([100, 200, null], 3, 2), [null, 150, null])
  assert.deepEqual(rollingMean([], 3), [])
})

// --- weekly buckets ---------------------------------------------------------------------

test('weeklyBuckets: Mon–Sun weeks across month and year boundaries', () => {
  const rows = [
    tx('2026-12-28', -1000, 'A', groceries), // Monday
    tx('2026-12-31', -2000, 'A', groceries),
    tx('2027-01-01', -4000, 'A', groceries), // same week, new year
    tx('2027-01-03', -8000, 'A', groceries), // Sunday, still that week
    tx('2027-01-04', -500, 'A', groceries), // next Monday
    tx('2027-01-04', -9999, 'A', transfer), // transfers ignored
  ]
  const weeks = weeklyBuckets({
    transactions: rows,
    categoryId: 'c-groc',
    through: '2027-01-05',
    weeks: 3,
    targetOn: () => 310000,
  })
  assert.deepEqual(
    weeks.map((w) => [w.from, w.to, w.spent_cents, w.partial]),
    [
      ['2026-12-21', '2026-12-27', 0, false],
      ['2026-12-28', '2027-01-03', 15000, false],
      ['2027-01-04', '2027-01-10', 500, true],
    ]
  )
  // Guide: target × 7 / days in the month of the Sunday (or data through for the open week).
  assert.equal(weeks[0].guide_cents, 70000) // Dec: 310000 × 7 / 31
  assert.equal(weeks[1].guide_cents, 70000) // Sunday 3 Jan: Jan has 31 days
})

test('weeklyBuckets: guide is null before the goal; 4-week average skips partial weeks', () => {
  const rows = []
  // Eight weeks from Mon 12 Oct 2026, $100 a week on Mondays, then $500 in the week of 30 Nov.
  for (let i = 0; i < 8; i++) {
    const d = new Date(Date.UTC(2026, 9, 12 + 7 * i)).toISOString().slice(0, 10)
    rows.push(tx(d, i === 7 ? -50000 : -10000, 'A', groceries))
  }
  rows.push(tx('2026-12-07', -3000, 'A', groceries))
  const weeks = weeklyBuckets({
    transactions: rows,
    categoryId: 'c-groc',
    through: '2026-12-07',
    weeks: 9,
    targetOn: (date) => (date >= '2026-12-01' ? 260000 : null),
  })
  assert.equal(weeks[0].from, '2026-10-12')
  assert.equal(weeks[7].from, '2026-11-30')
  assert.equal(weeks[6].guide_cents, null) // week to 29 Nov: before the goal
  assert.equal(weeks[7].guide_cents, 58710) // Sunday 6 Dec: 260000 × 7 / 31
  assert.equal(weeks[8].guide_cents, 58710) // open week: data through 7 Dec
  assert.equal(weeks[1].average_cents, null) // 2 weeks known < 3
  assert.equal(weeks[2].average_cents, 10000)
  assert.equal(weeks[7].average_cents, 20000) // (100 + 100 + 100 + 500) / 4
  assert.equal(weeks[8].partial, true)
  assert.equal(weeks[8].average_cents, null)
})

test('weeklyBuckets: a week touching an unreliable month is incomplete and has no average', () => {
  const weeks = weeklyBuckets({
    transactions: [],
    categoryId: 'c-groc',
    through: '2026-11-08',
    weeks: 2,
    targetOn: () => null,
    unreliable: new Set(['2026-10']),
  })
  assert.deepEqual(
    weeks.map((w) => [w.from, w.incomplete]),
    [
      ['2026-10-26', true],
      ['2026-11-02', false],
    ]
  )
})

test('completeWeeks: ends on data through when it is a Sunday, else the Sunday before', () => {
  assert.deepEqual(completeWeeks('2026-12-06', 4), { from: '2026-11-09', to: '2026-12-06' })
  assert.deepEqual(completeWeeks('2026-12-07', 4), { from: '2026-11-09', to: '2026-12-06' })
  assert.deepEqual(completeWeeks('2026-12-05', 4), { from: '2026-11-02', to: '2026-11-29' })
  assert.deepEqual(completeWeeks('2027-01-02', 1), { from: '2026-12-21', to: '2026-12-27' })
})

// --- brands -----------------------------------------------------------------------------

/** November groceries from the plan, plus a baseline of two months. */
function novemberGroceries() {
  const rows = [
    tx('2026-11-30', -131000, 'COSTCO WHS A', groceries),
    tx('2026-11-02', -7600, 'PAK N SAVE C', groceries),
    tx('2026-11-16', -75200, 'PAK N SAVE CLARENCE', groceries),
    tx('2026-11-30', -44700, 'PAKNSAVE CLARENCE', groceries),
  ]
  // 13 Woolworths trips at $62 under two truncated names, about three a week.
  for (let i = 0; i < 13; i++)
    rows.push(
      tx(day('2026-11', 1 + 2 * i), -6200, i % 2 ? 'WOOLWORTHS N' : 'WOOLWORTHS NZ', groceries)
    )
  rows.push(tx('2026-11-20', 1200, 'WOOLWORTHS NZ', groceries)) // refund
  for (const m of ['2026-05', '2026-06']) {
    for (let i = 0; i < 12; i++) rows.push(tx(day(m, 1 + 2 * i), -5000, 'WOOLWORTHS NZ', groceries))
    rows.push(tx(day(m, 28), -150000, 'PAK N SAVE C', groceries))
  }
  return rows
}

test('brandBreakdown: groups truncated names, counts trips and compares with the baseline', () => {
  const rows = brandBreakdown({
    transactions: novemberGroceries(),
    categoryId: 'c-groc',
    from: '2026-11-01',
    to: '2026-11-30',
    baselineMonths: ['2026-05', '2026-06'],
  })
  assert.deepEqual(
    rows.map((r) => r.brand),
    ["Pak'nSave", 'Costco', 'Woolworths']
  )
  const woolies = rows.find((r) => r.brand === 'Woolworths')
  assert.equal(woolies.trips, 13)
  assert.equal(woolies.average_cents, 6200)
  assert.equal(woolies.spent_cents, 13 * 6200 - 1200) // the refund reduces spend, not trips
  assert.equal(woolies.baseline_trips, 12)
  assert.equal(woolies.baseline_spent_cents, 60000)
  assert.equal(woolies.baseline_average_cents, 5000)
  const costco = rows.find((r) => r.brand === 'Costco')
  assert.equal(costco.baseline_spent_cents, 0)
  assert.equal(costco.baseline_average_cents, null)
  const pak = rows.find((r) => r.brand === "Pak'nSave")
  assert.equal(pak.trips, 3)
  assert.equal(pak.spent_cents, 127500)
})

test('brandBreakdown: folds the tail into Other and has no baseline without months', () => {
  const rows = []
  for (let i = 0; i < 9; i++) rows.push(tx('2026-11-03', -(1000 + i * 100), `SHOP ${i}`, shopping))
  const out = brandBreakdown({
    transactions: rows,
    categoryId: 'c-shop',
    from: '2026-11-01',
    to: '2026-11-30',
    baselineMonths: [],
    limit: 3,
  })
  assert.equal(out.length, 4)
  assert.deepEqual(
    out.slice(0, 3).map((r) => r.brand),
    ['Shop 8', 'Shop 7', 'Shop 6']
  )
  const rest = out[3]
  assert.equal(rest.brand, 'Other')
  assert.equal(rest.folded, 6)
  assert.equal(rest.trips, 6)
  assert.equal(rest.spent_cents, 1000 + 1100 + 1200 + 1300 + 1400 + 1500)
  assert.equal(rest.baseline_spent_cents, null)
  // One brand over the limit is shown by name rather than as "Other (1)".
  const four = brandBreakdown({
    transactions: rows.slice(0, 4),
    categoryId: 'c-shop',
    from: '2026-11-01',
    to: '2026-11-30',
    baselineMonths: [],
    limit: 3,
  })
  assert.equal(four.length, 4)
  assert.ok(!four.some((r) => r.brand === 'Other'))
})

// --- habit stats ------------------------------------------------------------------------

test('habitStats: lumpy goals split top-ups and big shops, now vs baseline', () => {
  const rows = novemberGroceries()
  const stats = habitStats({
    transactions: rows,
    categoryId: 'c-groc',
    through: '2026-12-07',
    baselineMonths: ['2026-05', '2026-06'],
    lumpy: true,
  })
  assert.equal(stats.from, '2026-11-09')
  assert.equal(stats.to, '2026-12-06')
  assert.equal(stats.threshold_cents, 20000) // 2.5 × $50 median is under the $200 floor
  const [topUps, big] = stats.lines
  assert.equal(topUps.kind, 'top_ups')
  // Woolworths trips on 9, 11, ... 25 Nov: 9 in 28 days.
  assert.equal(topUps.now.per_week, 2.3)
  assert.equal(topUps.now.average_cents, 6200)
  assert.equal(topUps.before.per_week, 2.8) // 24 in 61 days
  assert.equal(topUps.before.average_cents, 5000)
  assert.equal(big.kind, 'big_shops')
  assert.equal(big.now.per_week, 0.8) // 16 Nov and two on 30 Nov
  assert.equal(big.now.average_cents, Math.round((75200 + 131000 + 44700) / 3))
  assert.equal(big.before.per_week, 0.2)
  assert.equal(stats.incomplete, false)
  assert.equal(stats.no_baseline, false)
})

test('habitStats: one_off goals get one purchases line; no baseline months', () => {
  const rows = [
    tx('2026-11-10', -3400, 'CAFE', other),
    tx('2026-11-12', -3400, 'CAFE', other),
    tx('2026-11-12', 1000, 'CAFE', other), // refund: not a purchase
  ]
  const stats = habitStats({
    transactions: rows,
    categoryId: 'c-other',
    through: '2026-12-07',
    baselineMonths: [],
    lumpy: false,
    unreliable: new Set(['2026-11']),
  })
  assert.equal(stats.lines.length, 1)
  assert.equal(stats.lines[0].kind, 'purchases')
  assert.equal(stats.lines[0].now.per_week, 0.5)
  assert.equal(stats.lines[0].now.average_cents, 3400)
  assert.deepEqual(stats.lines[0].before, { per_week: null, average_cents: null })
  assert.equal(stats.threshold_cents, null)
  assert.equal(stats.no_baseline, true)
  assert.equal(stats.incomplete, true)
})

// --- view -------------------------------------------------------------------------------

/** One busy spending account from Oct 2025, so coverage reads complete, with one gap month. */
function household() {
  const rows = []
  for (let m = '2025-10'; m <= '2026-12'; ) {
    const last = m === '2026-12' ? 7 : 28
    if (m !== '2026-03') for (let d = 1; d <= last; d++) rows.push(tx(day(m, d), -1000, 'X', other))
    const [y, mm] = m.split('-').map(Number)
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`
  }
  for (const m of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']) {
    for (let i = 0; i < 12; i++) rows.push(tx(day(m, 1 + 2 * i), -6000, 'WOOLWORTHS NZ', groceries))
    rows.push(tx(day(m, 27), -230000, 'PAK N SAVE C', groceries))
  }
  rows.push(...novemberGroceries().filter((t) => t.date >= '2026-11-01'))
  rows.push(tx('2026-12-03', -9300, 'WOOLWORTHS N', groceries))
  return rows
}

test('focusDetailView: months from the first data, split, flags, target and rolling line', () => {
  const g = goal()
  const view = focusDetailView({
    goals: [g],
    categoryId: 'c-groc',
    categoryRef: { id: 'c-groc', name: 'Groceries', color: null },
    accounts: [{ id: 'acc', name: 'Spending', type: 'spending' }],
    snapshot: { transactions: household() },
    today: TODAY,
    from: '2025-07-01',
  })
  assert.equal(view.months[0].month, '2025-10') // data starts in Oct 2025, not 18 months back
  assert.equal(view.months.at(-1).month, '2026-12')
  assert.equal(view.months.length, 15)
  const by = Object.fromEntries(view.months.map((p) => [p.month, p]))
  assert.equal(by['2026-03'].complete, false) // gap month
  assert.equal(by['2026-12'].complete, false)
  assert.equal(by['2026-12'].in_progress, true)
  assert.equal(by['2026-11'].complete, true)
  // November: Costco and both Pak'nSave big shops are large; Woolworths runs and the small
  // Pak'nSave shop are top-ups. The refund comes off the top-ups.
  assert.equal(by['2026-11'].large_cents, 131000 + 75200 + 44700)
  assert.equal(by['2026-11'].regular_cents, 13 * 6200 - 1200 + 7600)
  assert.equal(by['2026-11'].regular_cents + by['2026-11'].large_cents, by['2026-11'].spent_cents)
  assert.equal(view.large_threshold_cents, 20000)
  // Target only from the month the goal started.
  assert.equal(by['2026-11'].target_cents, null)
  assert.equal(by['2026-12'].target_cents, 260000)
  // Rolling: complete months only, at least 2 in the window, none for incomplete months.
  assert.equal(by['2026-03'].rolling_cents, null)
  assert.equal(by['2026-04'].rolling_cents, 0) // Feb and Apr (no groceries yet); Mar skipped
  assert.equal(by['2026-05'].rolling_cents, Math.round(302000 / 2)) // Apr and May
  assert.equal(by['2026-12'].rolling_cents, null)
  assert.equal(
    by['2026-11'].rolling_cents,
    Math.round((302000 + 302000 + by['2026-11'].spent_cents) / 3)
  )
  assert.deepEqual(view.starts, ['2026-12'])
  assert.equal(view.through, '2026-12-07')
  assert.equal(view.weeks.length, 16)
  assert.equal(view.weeks.at(-1).from, '2026-12-07')
  assert.deepEqual(
    view.brands.map((b) => [b.month, b.partial]),
    [
      ['2026-12', true],
      ['2026-11', false],
    ]
  )
  assert.equal(view.habits.lines[0].kind, 'top_ups')
})

test('focusDetailView: one_off goals split everyday vs one-offs', () => {
  const rows = household()
  for (const m of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'])
    for (let i = 0; i < 6; i++) rows.push(tx(day(m, 2 + 3 * i), -4000, 'KMART', shopping))
  rows.push(
    tx('2026-11-28', -63800, 'SPOTLIGHT', shopping),
    tx('2026-11-29', -4000, 'KMART', shopping)
  )
  const g = goal({ category_id: 'c-shop', style: 'one_off', baseline_cents: 124800 })
  const view = focusDetailView({
    goals: [g],
    categoryId: 'c-shop',
    categoryRef: { id: 'c-shop', name: 'Shopping', color: null },
    accounts: [{ id: 'acc', name: 'Spending', type: 'spending' }],
    snapshot: { transactions: rows },
    today: TODAY,
    from: '2025-07-01',
  })
  const nov = view.months.find((p) => p.month === '2026-11')
  assert.equal(nov.large_cents, 63800)
  assert.equal(nov.regular_cents, 4000)
  assert.equal(view.large_threshold_cents, 31200) // 25% of $1,248 beats 3 × $40
  assert.equal(view.habits.lines[0].kind, 'purchases')
})

test('focusDetailView: target per month follows the goal row active then; null without a goal', () => {
  const rows = [
    goal({ id: 'a', started_on: '2026-10-01', ended_on: '2026-11-15', target_cents: 280000 }),
    goal({
      id: 'b',
      started_on: '2026-11-15',
      target_cents: 260000,
      created_at: '2026-11-15T00:00:00Z',
    }),
  ]
  const view = focusDetailView({
    goals: rows,
    categoryId: 'c-groc',
    categoryRef: { id: 'c-groc', name: 'Groceries', color: null },
    accounts: [{ id: 'acc', name: 'Spending', type: 'spending' }],
    snapshot: { transactions: household() },
    today: TODAY,
    from: '2025-07-01',
  })
  const target = Object.fromEntries(view.months.map((p) => [p.month, p.target_cents]))
  assert.equal(target['2026-09'], null)
  assert.equal(target['2026-10'], 280000)
  assert.equal(target['2026-11'], 260000) // changed mid-month: judged by the new row
  assert.deepEqual(view.starts, ['2026-10']) // the target change is not a new start
  assert.equal(view.goal.id, 'b')
  assert.equal(
    focusDetailView({
      goals: rows,
      categoryId: 'c-none',
      categoryRef: { id: 'c-none', name: 'X', color: null },
      accounts: [],
      snapshot: { transactions: [] },
      today: TODAY,
      from: '2025-07-01',
    }),
    null
  )
})

test('detailSnapshotFrom, goalStarts and latestGoalRow', () => {
  assert.equal(detailSnapshotFrom(goal(), TODAY), '2025-07-01')
  assert.equal(detailSnapshotFrom(goal({ baseline_months: ['2025-01'] }), TODAY), '2025-01-01')
  assert.deepEqual(
    goalStarts([
      { started_on: '2026-01-05', ended_on: '2026-02-01' },
      { started_on: '2026-02-01', ended_on: '2026-03-10' },
      { started_on: '2026-06-01', ended_on: '2026-06-01' }, // never covered a day
      { started_on: '2026-09-01', ended_on: null },
    ]),
    ['2026-01', '2026-09']
  )
  const ended = goal({ id: 'old', ended_on: '2026-12-05', started_on: '2026-10-01' })
  const active = goal({ id: 'new', started_on: '2026-12-05' })
  assert.equal(latestGoalRow([active, ended], 'c-groc').id, 'new')
  assert.equal(latestGoalRow([ended], 'c-groc').id, 'old')
  assert.equal(latestGoalRow([ended], 'c-x'), null)
})
