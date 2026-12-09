const { test } = require('node:test')
const assert = require('node:assert/strict')
const { focusSectionView, focusSnapshotFrom } = require('../src/lib/finance/focus-view.ts')
const { formatFocusContext } = require('../src/lib/ai/focus-context.ts')
const { focusMonthResults, goalStartedOn } = require('../src/lib/finance/focus-results.ts')
const { summaryFromSnapshot, buildSummaryPrompt } = require('../src/lib/finance/summary-calc.ts')

/*
 * PR 5 of the focus dashboard: Claude awareness. Chat context, recap data and their wording.
 * The connector's focus outputs are tested in mcp-tools.test.cjs.
 */

const TODAY = '2026-12-09'
const groceries = { id: 'c-groc', name: 'Groceries', type: 'expense', color: null }
const shopping = { id: 'c-shop', name: 'Shopping', type: 'expense', color: null }
const other = { id: 'c-other', name: 'Other', type: 'expense', color: null }
const accounts = [{ id: 'acc', name: 'Spending', type: 'spending' }]
let n = 0
const tx = (date, amount, category, merchant = 'X') => ({
  id: `t${++n}`,
  account_id: 'acc',
  date,
  amount_cents: amount,
  merchant_name: merchant,
  description: merchant,
  notes: null,
  is_recurring: false,
  category_id: category.id,
  category: { name: category.name, color: null, type: category.type },
})
const day = (m, d) => `${m}-${String(d).padStart(2, '0')}`

function transactions() {
  const rows = []
  const busy = (m, last = 28) => {
    for (let d = 1; d <= last; d++) rows.push(tx(day(m, d), -1000, other))
  }
  for (const m of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
    busy(m)
    for (const d of [1, 2, 3, 4]) rows.push(tx(day(m, d), -6000, groceries, 'WOOLWORTHS N'))
  }
  busy('2026-12', 7)
  rows.push(tx('2026-11-30', -130996, groceries, 'COSTCO WHS A'))
  rows.push(tx('2026-11-30', -44712, groceries, 'PAK N SAVE'))
  rows.push(tx('2026-12-07', -9300, groceries, 'WOOLWORTHS N'))
  rows.push(tx('2026-12-05', -63800, shopping, 'SPOTLIGHT'))
  return rows
}

const goal = (extra = {}) => ({
  id: 'g-groc',
  household_id: 'h',
  category_id: groceries.id,
  baseline_cents: 319000,
  baseline_months: ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-11'],
  target_cents: 260000,
  style: 'lumpy',
  started_on: '2026-12-01',
  ended_on: null,
  created_by: 'u',
  created_at: '2026-12-01T00:00:00Z',
  ...extra,
})
const shoppingGoal = goal({
  id: 'g-shop',
  category_id: shopping.id,
  baseline_cents: 124800,
  baseline_months: [],
  target_cents: 100000,
  style: 'one_off',
  started_on: '2027-01-01',
})

function chatFocus(goals, today = TODAY) {
  const snapshot = { transactions: transactions(), categories: [groceries, shopping, other] }
  const from = focusSnapshotFrom(goals, '2026-12')
  const view = focusSectionView({ goals, accounts, snapshot, month: '2026-12', today, from })
  assert.equal(view.kind, 'current')
  return { view, goals }
}

test('chat focus block: goal terms, pace to data through, left per week, rolling figures, week and saved', () => {
  const goals = [goal(), shoppingGoal]
  const text = formatFocusContext(chatFocus(goals), TODAY).join('\n')
  assert.match(text, /^## Focus goals/)
  assert.match(text, /Data to 2026-12-07\. Pace is measured to this date, not today\./)
  assert.match(text, /Saved vs old normal: no complete month yet; first result on 2027-01-01\./)
  assert.match(text, /### Groceries \(lumpy: big shops \+ top-ups\)/)
  assert.match(
    text,
    /Old normal \$3,190\/month \(median of 2026-05, .*2026-11\)\. Target \$2,600\/month\. Goal since 2026-12-01\./
  )
  assert.match(
    text,
    /Month to date: \$93 of \$2,600; pace by day 7 of 31 is \$587, under pace by \$494\./
  )
  assert.match(text, /Left: \$2,507, about \$731 a week for 24 days\./)
  assert.match(
    text,
    /Last 4 weeks \(2026-11-10 to 2026-12-07\): \$1,850 vs \$2,938 old normal for 28 days, 37% below old normal\./
  )
  assert.match(text, /3-month average \(2026-09, 2026-10, 2026-11\): \$826, 74% below old normal\./)
  assert.match(
    text,
    /This week \(2026-12-07 to 2026-12-07\): \$93 of \$\d+ weekly guide; 1 purchase \(0 big shops, 1 top-up\)\./
  )
  assert.match(
    text,
    /Big shops \(\$200\+\) in the last 4 weeks before this month: 2026-11-30 \$1,757\./
  )
  // The upcoming Shopping goal: terms and spend so far, never judged.
  assert.match(
    text,
    /### Shopping \(one-offs flagged\)\nOld normal \$1,248\/month \(entered manually\)\. Target \$1,000\/month\. Goal starts 2027-01-01\.\nNot started: \$638 spent this month so far, not judged against the goal\./
  )
  // Compact: a few hundred tokens for two goals.
  assert.ok(text.length < 2000, `focus block is ${text.length} characters`)
})

test('chat focus block: stale data withholds pace, and an error or no goals adds nothing misleading', () => {
  const text = formatFocusContext(chatFocus([goal()], '2026-12-14'), '2026-12-14').join('\n')
  assert.match(
    text,
    /Data to 2026-12-07 \(7 days before today\): STALE\. Say the figures are waiting for recent transactions/
  )
  assert.match(text, /Month to date: \$93 of \$2,600; pace withheld \(stale data\)\./)
  assert.match(text, /\(before any unloaded transactions\)/)
  assert.doesNotMatch(text, /under pace|This month estimate/)
  assert.deepEqual(formatFocusContext(null, TODAY), [])
  assert.match(
    formatFocusContext({ error: 'unavailable' }, TODAY).join('\n'),
    /could not be loaded\. Say so if asked; do not guess them\./
  )
  // A target change: the goal start is the first row, and the target date is named.
  const changed = [
    goal({ id: 'old', ended_on: '2026-12-08' }),
    goal({
      id: 'new',
      started_on: '2026-12-08',
      target_cents: 240000,
      created_at: '2026-12-08T00:00:00Z',
    }),
  ]
  const after = formatFocusContext(chatFocus(changed), TODAY).join('\n')
  assert.match(after, /Target \$2,400\/month since 2026-12-08\. Goal since 2026-12-01\./)
})

test('goal start follows target changes back, but not across a stopped and restarted goal', () => {
  const rows = [
    goal({ id: 'a', started_on: '2026-07-01', ended_on: '2026-09-01' }),
    goal({ id: 'b', started_on: '2026-10-01', ended_on: '2026-11-01' }),
    goal({ id: 'c', started_on: '2026-11-01', ended_on: null }),
  ]
  assert.equal(goalStartedOn(rows, rows[2]), '2026-10-01')
  assert.equal(goalStartedOn(rows, rows[0]), '2026-07-01')
})

test('month results: complete months are under or over target; in progress and incomplete are not results', () => {
  const rows = transactions()
  const results = (month, complete, goals = [goal({ started_on: '2026-10-01' })]) =>
    focusMonthResults({
      goals,
      categories: [groceries, shopping],
      transactions: rows,
      month,
      today: TODAY,
      complete,
    })
  const [nov] = results('2026-11', true)
  assert.equal(nov.actual_cents, 24000 + 130996 + 44712)
  assert.equal(nov.vs_target_cents, nov.actual_cents - 260000)
  assert.equal(nov.vs_baseline_cents, nov.actual_cents - 319000)
  assert.deepEqual([nov.complete, nov.result], [true, 'under_target'])
  assert.equal(results('2026-11', false)[0].result, 'incomplete')
  assert.deepEqual(
    [results('2026-12', true)[0].complete, results('2026-12', true)[0].result],
    [false, 'in_progress']
  )
  assert.deepEqual(results('2026-09', true), []) // before the goal started
})

test('recap: a complete month reports each focus goal result to Claude, and asks for focusNote', () => {
  const snapshot = {
    transactions: transactions(),
    categories: [groceries, shopping, other],
    budgets: [],
    household: { id: 'h', name: 'Home', expected_monthly_income_cents: null },
    bankLinks: [],
  }
  const now = new Date('2026-12-09T00:00:00Z')
  const plain = summaryFromSnapshot(snapshot, '2026-11', now)
  assert.deepEqual(plain.focusGoals, [])
  assert.match(buildSummaryPrompt(plain, now), /"focusNote": null/)

  const goals = [goal({ started_on: '2026-11-01' })]
  const ctx = summaryFromSnapshot(snapshot, '2026-11', now, { goals, accounts })
  assert.deepEqual(
    ctx.focusGoals.map((g) => [g.category, g.actual_cents, g.complete, g.result]),
    [['Groceries', 199708, true, 'under_target']]
  )
  const prompt = buildSummaryPrompt(ctx, now)
  assert.match(
    prompt,
    /- Groceries: \$1,997\.08 vs target \$2,600\.00 \(\$602\.92 below target\) and old normal \$3,190\.00 \(\$1,192\.92 below old normal\); goal since 2026-11-01; under target/
  )
  assert.match(
    prompt,
    /never call an in-progress or incomplete month under target, a win or a saving/
  )
  assert.match(prompt, /"focusNote": "1-2 sentences per focus goal/)
})
