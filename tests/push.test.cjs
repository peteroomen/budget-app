const { test } = require('node:test')
const assert = require('node:assert/strict')
const { classifyEvents } = require('../src/lib/push/classify.ts')
const { runPushEvaluation } = require('../src/lib/push/evaluate.ts')

const NOW = new Date('2026-12-13T20:00:00Z') // NZ 2026-12-14

function tx({ id, amount_cents, category_id, type, name, date = '2026-12-05' }) {
  return {
    id,
    account_id: 'a1',
    date,
    amount_cents,
    merchant_name: name ?? 'UNKNOWN',
    description: name ?? 'UNKNOWN',
    notes: null,
    category_id,
    is_recurring: false,
    category: category_id ? { name, color: '#000', type } : null,
  }
}

function snapshot() {
  return {
    household: { id: 'h1', name: 'Oomen', expected_monthly_income_cents: 500000 },
    categories: [
      { id: 'c1', type: 'expense', name: 'Groceries', color: '#111' },
      { id: 'c2', type: 'expense', name: 'Dining', color: '#222' },
      { id: 'c3', type: 'income', name: 'Salary', color: '#333' },
      { id: 'c4', type: 'transfer', name: 'Savings', color: '#444' },
    ],
    budgets: [
      { category_id: 'c1', amount_cents: 20000 },
      { category_id: 'c2', amount_cents: 10000 },
    ],
    transactions: [
      tx({ id: 't1', amount_cents: -25000, category_id: 'c1', type: 'expense', name: 'Groceries' }),
      tx({ id: 't2', amount_cents: -8500, category_id: 'c2', type: 'expense', name: 'Dining' }),
      tx({ id: 't3', amount_cents: 500000, category_id: 'c3', type: 'income', name: 'Salary' }),
      tx({ id: 't4', amount_cents: -100000, category_id: 'c4', type: 'transfer', name: 'Savings' }),
      tx({ id: 't5', amount_cents: -6000, category_id: null, type: null, name: 'WHO' }),
      tx({ id: 't6', amount_cents: -35000, category_id: 'c1', type: 'expense', name: 'BIGSHOP' }),
      tx({ id: 't7', amount_cents: -40000, category_id: null, type: null, name: 'HUGE' }),
    ],
    bankLinks: [],
  }
}

function byType(events, type) {
  return events.filter((e) => e.type === type)
}

test('cap crossings fire once each by category and month', () => {
  const events = classifyEvents(snapshot(), [], NOW)
  const over = byType(events, 'cap_100')
  const near = byType(events, 'cap_80')
  assert.equal(over.length, 1)
  assert.equal(over[0].subjectKey, 'c1')
  assert.equal(over[0].periodKey, '2026-12')
  assert.equal(near.length, 1)
  assert.equal(near[0].subjectKey, 'c2')
})

test('transfers and income never trigger an event', () => {
  const events = classifyEvents(snapshot(), ['t3', 't4'], NOW)
  assert.equal(
    events.some((e) => e.subjectKey === 'c4' || e.subjectKey === 't3' || e.subjectKey === 't4'),
    false
  )
})

test('large and review alerts fire only for newly imported transactions', () => {
  const events = classifyEvents(snapshot(), ['t5', 't6'], NOW)
  const large = byType(events, 'large_spend')
  const review = byType(events, 'review_needed')
  assert.deepEqual(
    large.map((e) => e.subjectKey),
    ['t6']
  )
  assert.deepEqual(
    review.map((e) => e.subjectKey),
    ['t5']
  )
  // t1 is not new, so no spend alert despite its size
  assert.equal(
    events.some((e) => e.subjectKey === 't1' && e.type !== 'cap_100'),
    false
  )
})

test('a large uncategorised transaction alerts as large, not review', () => {
  const events = classifyEvents(snapshot(), ['t7'], NOW)
  assert.deepEqual(
    byType(events, 'large_spend').map((e) => e.subjectKey),
    ['t7']
  )
  assert.equal(
    events.some((e) => e.type === 'review_needed' && e.subjectKey === 't7'),
    false
  )
})

test('thresholds are configurable', () => {
  const events = classifyEvents(snapshot(), ['t5', 't6', 't7'], NOW, {
    largeSpendCents: 50000,
    reviewFloorCents: 50000,
  })
  assert.equal(byType(events, 'large_spend').length, 0)
  assert.equal(byType(events, 'review_needed').length, 0)
  // cap events still fire
  assert.equal(byType(events, 'cap_100').length, 1)
})

// ---- evaluator ----

function fakeRepo(overrides = {}) {
  const deleted = []
  return {
    deleted,
    newEvents: async (_h, events) => events,
    subscriptions: async () => [{ id: 's1', endpoint: 'e1', p256dh: 'p', auth: 'a' }],
    deleteSubscription: async (id) => {
      deleted.push(id)
    },
    ...overrides,
  }
}

function fakeSender(result = { ok: true }) {
  const calls = []
  const fn = async (sub, msg) => {
    calls.push({ sub, msg })
    return typeof result === 'function' ? result(sub, msg) : result
  }
  fn.calls = calls
  return fn
}

test('evaluator sends each new event to each subscription', async () => {
  const send = fakeSender()
  const out = await runPushEvaluation({
    repo: fakeRepo(),
    send,
    householdId: 'h1',
    snapshot: snapshot(),
    newTransactionIds: ['t5', 't6'],
    now: NOW,
  })
  assert.ok(out.events > 0)
  assert.equal(send.calls.length, out.events)
  assert.equal(out.sent, out.events)
})

test('already-sent events (dedupe) are not pushed', async () => {
  const send = fakeSender()
  const out = await runPushEvaluation({
    repo: fakeRepo({ newEvents: async () => [] }),
    send,
    householdId: 'h1',
    snapshot: snapshot(),
    newTransactionIds: ['t5', 't6'],
    now: NOW,
  })
  assert.equal(out.events, 0)
  assert.equal(send.calls.length, 0)
})

test('a dead endpoint is pruned and not retried', async () => {
  const repo = fakeRepo()
  const send = fakeSender({ ok: false, gone: true, error: 'push_410' })
  const out = await runPushEvaluation({
    repo,
    send,
    householdId: 'h1',
    snapshot: snapshot(),
    newTransactionIds: ['t5', 't6'],
    now: NOW,
  })
  assert.deepEqual(repo.deleted, ['s1'])
  assert.equal(out.pruned, 1)
  assert.equal(out.sent, 0)
  // stopped after the first gone response, so only one attempt on that sub
  assert.equal(send.calls.length, 1)
})
