const { test } = require('node:test')
const assert = require('node:assert/strict')
const { classifyFocusEvents } = require('../src/lib/push/focus-events.ts')
const { collapse, runPushEvaluation } = require('../src/lib/push/evaluate.ts')
const {
  focusWeeklyLines,
  focusWeeklySummary,
  isFocusWeeklyTime,
  recapSunday,
} = require('../src/lib/finance/focus-weekly.ts')

// Friday 4 Dec 2026, 4pm in Auckland (NZDT, UTC+13).
const NOW = new Date('2026-12-04T03:00:00Z')
const CATS = {
  groc: { id: 'c-groc', name: 'Groceries', type: 'expense', color: '#111' },
  shop: { id: 'c-shop', name: 'Shopping', type: 'expense', color: '#222' },
  other: { id: 'c-other', name: 'Other', type: 'expense', color: '#333' },
  tfr: { id: 'c-tfr', name: 'Savings', type: 'transfer', color: '#444' },
}
const accounts = [{ id: 'acc', name: 'Spending', type: 'spending' }]

let seq = 0
function tx(date, amount, cat, name = 'SHOP', id) {
  return {
    id: id ?? `t${++seq}`,
    account_id: 'acc',
    date,
    amount_cents: amount,
    merchant_name: name,
    description: name,
    notes: null,
    category_id: cat.id,
    is_recurring: false,
    category: { name: cat.name, color: cat.color, type: cat.type },
  }
}

const addDays = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

/** One small "Other" purchase every day, so months read as complete coverage. */
function filler(from, to, skip = () => false) {
  const rows = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (!skip(d)) rows.push(tx(d, -500, CATS.other))
  return rows
}

function goal(over) {
  return {
    id: `g-${over.category_id}`,
    household_id: 'h1',
    baseline_cents: 300000,
    baseline_months: [],
    target_cents: 260000,
    style: 'lumpy',
    ended_on: null,
    created_by: 'u1',
    created_at: '2026-10-01T00:00:00Z',
    ...over,
  }
}

const groceriesGoal = goal({ category_id: 'c-groc', started_on: '2026-10-01' })
const shoppingGoal = goal({
  category_id: 'c-shop',
  started_on: '2026-12-01',
  baseline_cents: 120000,
  target_cents: 100000,
  style: 'one_off',
})

function fixture({ through = '2026-12-04', skip, extra = [] } = {}) {
  return {
    categories: Object.values(CATS),
    transactions: [
      ...filler('2026-09-01', through, skip),
      tx('2026-10-12', -240000, CATS.groc, 'PAK N SAVE'),
      tx('2026-11-12', -230000, CATS.groc, 'PAK N SAVE'),
      tx('2026-12-03', -8600, CATS.groc, 'WOOLWORTHS', 't-new'),
      tx('2026-12-02', -30000, CATS.shop, 'KMART', 't-kmart'),
      ...extra,
    ],
  }
}

function run({
  now = NOW,
  snapshot = fixture(),
  goals = [groceriesGoal, shoppingGoal],
  bank = [],
} = {}) {
  return classifyFocusEvents({
    goals,
    accounts,
    snapshot,
    from: '2026-09-01',
    newBankTransactionIds: bank,
    now,
  })
}
const ofType = (events, type) => events.filter((e) => e.type === type)

// ---- focus_after_spend ----

test('after-spend: a new bank purchase in a focus category names the date and what is left', () => {
  const [e, ...rest] = ofType(run({ bank: ['t-new'] }), 'focus_after_spend')
  assert.equal(rest.length, 0)
  assert.equal(e.subjectKey, 'c-groc')
  assert.equal(e.periodKey, '2026-12-04')
  assert.equal(
    e.body,
    'Groceries: $86 at WOOLWORTHS on 3 Dec. $2,514 left this month, about $652 a week.'
  )
  assert.equal(e.url, '/dashboard')
})

test('after-spend: one event per category per day, counting extra purchases', () => {
  const snapshot = fixture({ extra: [tx('2026-12-04', -1200, CATS.groc, 'BAKERY', 't-b')] })
  const events = ofType(run({ snapshot, bank: ['t-new', 't-b'] }), 'focus_after_spend')
  assert.equal(events.length, 1)
  assert.match(events[0].body, /^Groceries: \$12 at BAKERY on 4 Dec \(\+1 more\)\./)
})

test('after-spend: over target says how far over, with no weekly figure', () => {
  const snapshot = fixture({ extra: [tx('2026-12-04', -300000, CATS.groc, 'COSTCO', 't-c')] })
  const [e] = ofType(run({ snapshot, bank: ['t-c'] }), 'focus_after_spend')
  assert.match(e.body, /\$486 over the \$2,600 target this month\.$/)
})

test('after-spend: not for statement imports, other categories, transfers or old purchases', () => {
  const snapshot = fixture({
    extra: [
      tx('2026-12-03', -5000, CATS.other, 'X', 't-other'),
      tx('2026-12-03', -5000, { ...CATS.tfr, id: 'c-groc' }, 'TFR', 't-tfr'),
      tx('2026-11-29', -5000, CATS.groc, 'LATE', 't-late'),
    ],
  })
  assert.equal(ofType(run({ snapshot, bank: [] }), 'focus_after_spend').length, 0)
  assert.equal(
    ofType(run({ snapshot, bank: ['t-other', 't-tfr', 't-late'] }), 'focus_after_spend').length,
    0
  )
})

// ---- focus_pace ----

test('pace: more than 15% over pace fires once per category and ISO week', () => {
  const events = ofType(run(), 'focus_pace')
  assert.equal(events.length, 1)
  const [e] = events
  assert.equal(e.subjectKey, 'c-shop')
  assert.equal(e.periodKey, '2026-W49')
  assert.equal(e.body, 'Shopping is $171 over pace for 4 Dec: $300 spent against $129.')
})

test('pace: 15% over or less does not fire', () => {
  // Pace for $1,000 on day 4 of 31 is $129.03; 15% over is $148.38.
  const at = (cents) => {
    const snap = fixture()
    snap.transactions.find((t) => t.id === 't-kmart').amount_cents = -cents
    return ofType(run({ snapshot: snap }), 'focus_pace').length
  }
  assert.equal(at(14838), 0)
  assert.equal(at(14900), 1)
})

test('pace: suppressed when the data is stale', () => {
  // Data stops on 4 Dec; on 9 Dec it is 5 days old.
  const now = new Date('2026-12-09T03:00:00Z')
  assert.equal(ofType(run({ now }), 'focus_pace').length, 0)
})

// ---- focus_win ----

test('win: a closed month under target, with the step-down after a second month under', () => {
  const wins = ofType(run(), 'focus_win').filter((e) => e.subjectKey === 'c-groc')
  assert.equal(wins.length, 1)
  const [e] = wins
  assert.equal(e.periodKey, '2026-11')
  assert.equal(
    e.body,
    'November groceries: $2,300, $300 under the $2,600 target and $700 under your old normal.' +
      ' Under target twice in a row. Lower it to $2,400?'
  )
  assert.equal(e.url, '/dashboard')
})

test('win: no step-down when only the last month was under target', () => {
  const snap = fixture()
  snap.transactions.find(
    (t) => t.date === '2026-10-12' && t.category_id === 'c-groc'
  ).amount_cents = -270000
  const [e] = ofType(run({ snapshot: snap }), 'focus_win').filter((x) => x.subjectKey === 'c-groc')
  assert.doesNotMatch(e.body, /Lower it/)
})

test('win: never on incomplete coverage, and not before the closed month settles', () => {
  // November's statement stops on the 14th: partial, so no win and no milestone.
  const partial = fixture({ skip: (d) => d >= '2026-11-15' && d <= '2026-11-30' })
  assert.equal(ofType(run({ snapshot: partial }), 'focus_win').length, 0)
  // On 2 Dec, data only runs to 2 Dec: 30 Nov purchases may still settle.
  const early = new Date('2026-12-02T03:00:00Z')
  assert.equal(
    ofType(run({ now: early, snapshot: fixture({ through: '2026-12-02' }) }), 'focus_win').length,
    0
  )
})

test('milestones: each passed amount is a candidate; only the highest new one is pushed', () => {
  const milestones = ofType(run(), 'focus_win').filter((e) => e.subjectKey === 'saved')
  // Saved: Oct $600 + Nov $700 = $1,300.
  assert.deepEqual(
    milestones.map((e) => e.periodKey),
    ['50000', '100000']
  )
  const pushed = collapse(milestones)
  assert.equal(pushed.length, 1)
  assert.equal(pushed[0].periodKey, '100000')
  assert.match(pushed[0].body, /\$1,300 less than your old normal/)
})

// ---- focus_weekly ----

test('weekly: Sunday from 4pm Auckland time, across both DST changes', () => {
  // DST ends 5 Apr 2026 (NZST, UTC+12): 04:30 UTC is 4:30pm Sunday.
  assert.equal(isFocusWeeklyTime(new Date('2026-04-05T04:30:00Z')), true)
  assert.equal(isFocusWeeklyTime(new Date('2026-04-05T02:30:00Z')), false) // 2:30pm
  // DST starts 27 Sep 2026 (NZDT, UTC+13): 04:30 UTC is 5:30pm Sunday.
  assert.equal(isFocusWeeklyTime(new Date('2026-09-27T04:30:00Z')), true)
  // The same UTC time on Saturday, and 12:30am Monday, are outside the window.
  assert.equal(isFocusWeeklyTime(new Date('2026-09-26T04:30:00Z')), false)
  assert.equal(isFocusWeeklyTime(new Date('2026-12-06T11:30:00Z')), false)
  assert.equal(isFocusWeeklyTime(new Date('2026-12-06T10:59:00Z')), true) // 11:59pm Sunday
  assert.equal(recapSunday('2026-12-06'), '2026-12-06')
  assert.equal(recapSunday('2026-12-07'), '2026-12-06')
})

function weeklyFixture() {
  return fixture({
    through: '2026-12-06',
    extra: [
      tx('2026-11-30', -25000, CATS.groc, 'COSTCO'),
      tx('2026-12-04', -4000, CATS.groc, 'WOOLWORTHS'),
    ],
  })
}

test("weekly: last week vs the guide with shop counts, plus this week's guide", () => {
  const sunday = new Date('2026-12-06T04:30:00Z') // 5:30pm Sunday 6 Dec
  const events = ofType(run({ now: sunday, snapshot: weeklyFixture() }), 'focus_weekly')
  assert.equal(events.length, 1)
  const [e] = events
  assert.equal(e.subjectKey, 'household')
  assert.equal(e.periodKey, '2026-W49')
  // Groceries: 30 Nov $250 (big), 3 Dec $86 and 4 Dec $40 (top-ups). Guide: $2,600 × 7 / 31.
  // Next week: ($2,600 − $126) × 7 / 25 days left from 7 Dec.
  // Shopping started 1 Dec, so its first week is 6 days: $1,000 × 6 / 31.
  assert.deepEqual(e.body.split('\n'), [
    'Groceries: $376 of $587, 1 big shop, 2 top-ups. This week: $693.',
    'Shopping: $300 of $194, 1 purchase. This week: $196.',
  ])
  assert.equal(ofType(run({ snapshot: weeklyFixture() }), 'focus_weekly').length, 0) // Friday
})

test('weekly: notes data that stops before Sunday', () => {
  const summary = focusWeeklySummary({
    goals: [groceriesGoal],
    categories: Object.values(CATS),
    transactions: weeklyFixture().transactions,
    through: '2026-12-04',
    today: '2026-12-06',
  })
  assert.equal(summary.partial, true)
  assert.equal(focusWeeklyLines(summary).at(-1), 'Data to 4 Dec, so last week may be incomplete.')
})

// ---- evaluator ----

test('evaluator pushes focus events with the cap events and collapses milestones', async () => {
  const calls = []
  const out = await runPushEvaluation({
    repo: {
      newEvents: async (_h, events) => events,
      subscriptions: async () => [{ id: 's1', endpoint: 'e', p256dh: 'p', auth: 'a' }],
      deleteSubscription: async () => {},
    },
    send: async (_s, msg) => {
      calls.push(msg)
      return { ok: true }
    },
    householdId: 'h1',
    snapshot: { ...fixture(), budgets: [], household: { id: 'h1' }, bankLinks: [] },
    newTransactionIds: ['t-new'],
    newBankTransactionIds: ['t-new'],
    now: NOW,
    focus: { goals: [groceriesGoal, shoppingGoal], accounts, from: '2026-09-01' },
  })
  const tags = calls.map((m) => m.tag)
  assert.ok(tags.includes('focus_after_spend:c-groc:2026-12-04'))
  assert.ok(tags.includes('focus_pace:c-shop:2026-W49'))
  assert.ok(tags.includes('focus_win:c-groc:2026-11'))
  assert.deepEqual(
    tags.filter((t) => t.startsWith('focus_win:saved')),
    ['focus_win:saved:100000']
  )
  assert.equal(out.sent, calls.length)
})

test('evaluator without focus input sends no focus events', async () => {
  const calls = []
  await runPushEvaluation({
    repo: {
      newEvents: async (_h, events) => events,
      subscriptions: async () => [{ id: 's1', endpoint: 'e', p256dh: 'p', auth: 'a' }],
      deleteSubscription: async () => {},
    },
    send: async (_s, msg) => {
      calls.push(msg)
      return { ok: true }
    },
    householdId: 'h1',
    snapshot: { ...fixture(), budgets: [], household: { id: 'h1' }, bankLinks: [] },
    newTransactionIds: ['t-new'],
    now: NOW,
  })
  assert.equal(calls.filter((m) => m.tag.startsWith('focus_')).length, 0)
})
