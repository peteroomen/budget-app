const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  isoWeekKey,
  periodKeyFor,
  shouldSendToday,
  digestMonth,
  buildWeeklyDigest,
  renderWeeklyEmail,
} = require('../src/lib/email/digest.ts')
const { runWeeklyEmails } = require('../src/lib/email/send.ts')

const MONDAY = new Date('2026-12-13T20:00:00Z') // NZ 2026-12-14, Monday
const TUESDAY = new Date('2026-12-14T20:00:00Z') // NZ 2026-12-15, Tuesday
const FIRST_MONDAY = new Date('2026-12-06T20:00:00Z') // NZ 2026-12-07, Monday, day 7

function snapshot(overrides = {}) {
  return {
    household: { id: 'h1', name: 'Oomen', expected_monthly_income_cents: 500000 },
    categories: [
      { id: 'c1', type: 'expense', name: 'Groceries', color: '#111' },
      { id: 'c2', type: 'expense', name: 'Dining', color: '#222' },
      { id: 'c3', type: 'income', name: 'Salary', color: '#333' },
    ],
    budgets: [
      { category_id: 'c1', amount_cents: 20000 },
      { category_id: 'c2', amount_cents: 10000 },
    ],
    transactions: [
      tx({ amount_cents: -25000, category_id: 'c1', type: 'expense', name: 'Groceries' }),
      tx({ amount_cents: -8500, category_id: 'c2', type: 'expense', name: 'Dining' }),
      tx({ amount_cents: 500000, category_id: 'c3', type: 'income', name: 'Salary' }),
      tx({ amount_cents: -3000, category_id: null, type: null, name: null, date: '2026-12-11' }),
    ],
    bankLinks: [],
    ...overrides,
  }
}

function tx({ amount_cents, category_id, type, name, date = '2026-12-05' }) {
  return {
    id: `t_${Math.random()}`,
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

const staleLink = {
  id: 'l1',
  account_id: 'a1',
  household_id: 'h1',
  owner_id: 'u1',
  provider_user_id: 'pu',
  provider_account_id: 'pa',
  name: 'ANZ',
  enabled: true,
  cutover_date: '2026-12-01',
  history_cursor: '',
  last_success_at: null,
  refreshed_at: null,
  last_recent_date: '2026-12-01',
  error_code: null,
  recent_refreshed_at: null,
  initial_history_complete: true,
  sync_pending: false,
}

test('isoWeekKey and periodKey use the ISO week year', () => {
  assert.equal(isoWeekKey('2026-01-01'), '2026-W01')
  assert.equal(isoWeekKey('2026-12-14'), '2026-W51')
  assert.equal(isoWeekKey('2027-01-01'), '2026-W53')
  assert.equal(periodKeyFor(MONDAY), '2026-W51')
})

test('shouldSendToday is true only on Monday in NZ time', () => {
  assert.equal(shouldSendToday(MONDAY), true)
  assert.equal(shouldSendToday(TUESDAY), false)
})

test('digest computes totals, flags caps, counts review, carries freshness', () => {
  const d = buildWeeklyDigest(snapshot({ bankLinks: [staleLink] }), MONDAY)
  assert.equal(d.month, '2026-12')
  assert.equal(d.income_cents, 500000)
  assert.equal(d.spend_cents, 36500)
  assert.equal(d.net_cents, 463500)
  assert.deepEqual(
    d.overCategories.map((c) => c.name),
    ['Groceries']
  )
  assert.equal(d.overCategories[0].percent, 125)
  assert.deepEqual(
    d.approachingCategories.map((c) => c.name),
    ['Dining']
  )
  assert.equal(d.approachingCategories[0].percent, 85)
  assert.equal(d.reviewCount, 1)
  assert.equal(d.bankWarnings.length, 1)
  assert.match(d.bankWarnings[0], /ANZ:/)
})

test('a transfer never counts as spend or income', () => {
  const snap = snapshot({
    categories: [{ id: 'c4', type: 'transfer', name: 'Savings', color: '#444' }],
    budgets: [],
    transactions: [
      tx({ amount_cents: -100000, category_id: 'c4', type: 'transfer', name: 'Savings' }),
    ],
    bankLinks: [],
  })
  const d = buildWeeklyDigest(snap, MONDAY)
  assert.equal(d.spend_cents, 0)
  assert.equal(d.income_cents, 0)
})

test('render includes subject, over cap, review count, unsubscribe link', () => {
  const d = buildWeeklyDigest(snapshot({ bankLinks: [staleLink] }), MONDAY)
  const email = renderWeeklyEmail(d, {
    recipientName: 'Peter',
    unsubscribeUrl: 'https://app.test/api/email/unsubscribe?token=tok-123',
    appUrl: 'https://app.test',
  })
  assert.match(email.subject, /December 2026/)
  assert.match(email.html, /Groceries/)
  assert.match(email.html, /token=tok-123/)
  assert.match(email.html, /need a category/)
  assert.match(email.text, /Over cap/)
  assert.match(email.text, /Unsubscribe:/)
})

function repo(overrides = {}) {
  const recorded = []
  const base = {
    recorded,
    households: async () => ['h1'],
    sentStatus: async () => null,
    snapshot: async () => snapshot(),
    recipients: async () => [
      { userId: 'u1', email: 'peter@example.test', name: 'Peter', optIn: true, token: 'tok-1' },
    ],
    recordSend: async (entry) => {
      recorded.push(entry)
    },
  }
  return { ...base, ...overrides }
}

function sender(result = { ok: true }) {
  const sent = []
  const fn = async (msg) => {
    sent.push(msg)
    return typeof result === 'function' ? result(msg) : result
  }
  fn.sent = sent
  return fn
}

test('no send off the target weekday unless forced', async () => {
  const r = repo()
  const s = sender()
  const out = await runWeeklyEmails({ repo: r, send: s, appUrl: 'https://app.test', now: TUESDAY })
  assert.equal(out.skippedWeekday, true)
  assert.equal(s.sent.length, 0)
  assert.equal(r.recorded.length, 0)

  const forced = await runWeeklyEmails({
    repo: repo(),
    send: s,
    appUrl: 'https://app.test',
    now: TUESDAY,
    force: true,
  })
  assert.equal(forced.skippedWeekday, false)
  assert.equal(s.sent.length, 1)
})

test('a prior successful send in the same week is not repeated', async () => {
  const r = repo({ sentStatus: async () => 'sent' })
  const s = sender()
  const out = await runWeeklyEmails({ repo: r, send: s, appUrl: 'https://app.test', now: MONDAY })
  assert.equal(out.households[0].status, 'already_sent')
  assert.equal(s.sent.length, 0)
})

test('opt-out and missing email are not emailed', async () => {
  const optedOut = repo({
    recipients: async () => [
      { userId: 'u1', email: 'a@example.test', name: null, optIn: false, token: 'tok-1' },
    ],
  })
  const s1 = sender()
  const o1 = await runWeeklyEmails({
    repo: optedOut,
    send: s1,
    appUrl: 'https://app.test',
    now: MONDAY,
  })
  assert.equal(o1.households[0].status, 'no_recipients')
  assert.equal(s1.sent.length, 0)

  const noEmail = repo({
    recipients: async () => [
      { userId: 'u1', email: null, name: null, optIn: true, token: 'tok-1' },
    ],
  })
  const s2 = sender()
  const o2 = await runWeeklyEmails({
    repo: noEmail,
    send: s2,
    appUrl: 'https://app.test',
    now: MONDAY,
  })
  assert.equal(o2.households[0].status, 'no_recipients')
  assert.equal(s2.sent.length, 0)
})

test('the unsubscribe link carries the recipient token', async () => {
  const s = sender()
  await runWeeklyEmails({ repo: repo(), send: s, appUrl: 'https://app.test', now: MONDAY })
  assert.equal(s.sent.length, 1)
  assert.match(s.sent[0].html, /api\/email\/unsubscribe\?token=tok-1/)
})

test('a snapshot failure is isolated and nothing is recorded', async () => {
  const r = repo({
    snapshot: async () => {
      throw new Error('rpc failed')
    },
  })
  const s = sender()
  const out = await runWeeklyEmails({ repo: r, send: s, appUrl: 'https://app.test', now: MONDAY })
  assert.equal(out.households[0].status, 'snapshot_error')
  assert.equal(s.sent.length, 0)
  assert.equal(r.recorded.length, 0)
})

test('a partial delivery is recorded as partial', async () => {
  let n = 0
  const r = repo({
    recipients: async () => [
      { userId: 'u1', email: 'a@example.test', name: 'A', optIn: true, token: 'tok-a' },
      { userId: 'u2', email: 'b@example.test', name: 'B', optIn: true, token: 'tok-b' },
    ],
  })
  const s = sender(() => {
    n += 1
    return n === 1 ? { ok: true } : { ok: false, error: 'resend_500' }
  })
  const out = await runWeeklyEmails({ repo: r, send: s, appUrl: 'https://app.test', now: MONDAY })
  assert.equal(out.households[0].status, 'partial')
  assert.equal(out.households[0].sent, 1)
  assert.equal(r.recorded[0].status, 'partial')
})

test('the first Monday of a month recaps the whole previous month', () => {
  assert.equal(digestMonth(FIRST_MONDAY), '2026-11')
  assert.equal(digestMonth(MONDAY), '2026-12')
  assert.equal(digestMonth(new Date('2026-12-07T20:00:00Z')), '2026-12') // NZ day 8

  const snap = snapshot({
    transactions: [
      tx({
        amount_cents: -25000,
        category_id: 'c1',
        type: 'expense',
        name: 'Groceries',
        date: '2026-11-20',
      }),
      tx({
        amount_cents: -9000,
        category_id: 'c2',
        type: 'expense',
        name: 'Dining',
        date: '2026-12-03',
      }),
    ],
  })
  const d = buildWeeklyDigest(snap, FIRST_MONDAY)
  assert.equal(d.month, '2026-11')
  assert.equal(d.recap, true)
  assert.equal(d.status, 'closed')
  assert.equal(d.spend_cents, 25000)
  assert.deepEqual(
    d.overCategories.map((c) => c.name),
    ['Groceries']
  )

  const email = renderWeeklyEmail(d, {
    recipientName: null,
    unsubscribeUrl: 'https://app.test/api/email/unsubscribe?token=t',
    appUrl: 'https://app.test',
  })
  assert.match(email.subject, /^Tide monthly recap — November 2026$/)
  assert.match(email.html, /Tide monthly recap/)

  const mid = buildWeeklyDigest(snapshot(), MONDAY)
  assert.equal(mid.recap, false)
  assert.match(
    renderWeeklyEmail(mid, { recipientName: null, unsubscribeUrl: 'u', appUrl: 'a' }).subject,
    /^Tide weekly update/
  )
})

test('a recap send loads the recap month and the month before it', async () => {
  const ranges = []
  const r = repo({
    snapshot: async (_h, from, to) => {
      ranges.push([from, to])
      return snapshot()
    },
  })
  await runWeeklyEmails({ repo: r, send: sender(), appUrl: 'https://app.test', now: FIRST_MONDAY })
  assert.deepEqual(ranges, [['2026-10-01', '2026-11-30']])
})

test('every send carries one-click List-Unsubscribe headers', async () => {
  const s = sender()
  await runWeeklyEmails({ repo: repo(), send: s, appUrl: 'https://app.test', now: MONDAY })
  assert.equal(
    s.sent[0].headers['List-Unsubscribe'],
    '<https://app.test/api/email/unsubscribe?token=tok-1>'
  )
  assert.equal(s.sent[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click')
})

// ---- Focus block ----

const focusGoal = {
  id: 'g1',
  household_id: 'h1',
  category_id: 'c1',
  baseline_cents: 300000,
  baseline_months: [],
  target_cents: 310000,
  style: 'lumpy',
  started_on: '2026-12-01',
  ended_on: null,
  created_by: 'u1',
  created_at: '2026-12-01T00:00:00Z',
}
const focusAccounts = [{ id: 'a1', name: 'Spending', type: 'spending' }]

function focusSnapshot() {
  const groc = (amount_cents, date) =>
    tx({ amount_cents, category_id: 'c1', type: 'expense', name: 'Groceries', date })
  return snapshot({
    transactions: [
      groc(-25000, '2026-12-07'),
      groc(-6000, '2026-12-10'),
      tx({
        amount_cents: -2000,
        category_id: 'c2',
        type: 'expense',
        name: 'Dining',
        date: '2026-12-13',
      }),
    ],
  })
}

test('the email Focus block shows the same numbers as the focus_weekly push', async () => {
  const s = sender()
  const r = repo({
    snapshot: async () => focusSnapshot(),
    focus: async () => ({ goals: [focusGoal], accounts: focusAccounts }),
  })
  await runWeeklyEmails({ repo: r, send: s, appUrl: 'https://app.test', now: MONDAY })
  const { text, html } = s.sent[0]

  const { classifyFocusEvents } = require('../src/lib/push/focus-events.ts')
  const [push] = classifyFocusEvents({
    goals: [focusGoal],
    accounts: focusAccounts,
    snapshot: focusSnapshot(),
    from: '2026-12-01',
    newBankTransactionIds: [],
    now: new Date('2026-12-13T04:30:00Z'), // Sunday 13 Dec, 5:30pm NZDT
  }).filter((e) => e.type === 'focus_weekly')
  // Groceries week 7–13 Dec: $310 (1 big shop, 1 top-up) of $700. Next: ($3,100 − $310) × 7 / 18.
  assert.equal(push.body, 'Groceries: $310 of $700, 1 big shop, 1 top-up. This week: $1,085.')
  assert.ok(text.includes(`Focus, last week:\n- ${push.body}`))
  assert.ok(html.includes('<strong>Focus, last week</strong><br/>Groceries: $310 of $700'))
})

test('no Focus block without goals, or when focus data fails to load', async () => {
  const failing = async () => {
    throw new Error('focus unavailable')
  }
  for (const focus of [async () => ({ goals: [], accounts: focusAccounts }), failing]) {
    const s = sender()
    await runWeeklyEmails({
      repo: repo({ focus }),
      send: s,
      appUrl: 'https://app.test',
      now: MONDAY,
    })
    assert.equal(s.sent.length, 1)
    assert.ok(!s.sent[0].text.includes('Focus'))
    assert.ok(!s.sent[0].html.includes('Focus'))
  }
})

test('the Focus block escapes category names in HTML', () => {
  const row = {
    category_id: 'c1',
    name: '<b>Food</b>',
    style: 'one_off',
    from: '2026-12-07',
    to: '2026-12-13',
    spent_cents: 1000,
    guide_cents: 2000,
    purchases: 1,
    top_ups: null,
    big_shops: null,
    next_guide_cents: 2000,
    next_over_cents: 0,
  }
  const d = buildWeeklyDigest(snapshot(), MONDAY, {
    week_key: '2026-W50',
    from: '2026-12-07',
    to: '2026-12-13',
    through: '2026-12-13',
    partial: false,
    rows: [row],
  })
  const email = renderWeeklyEmail(d, { recipientName: null, unsubscribeUrl: 'u', appUrl: 'a' })
  assert.ok(email.html.includes('&lt;b&gt;Food&lt;/b&gt;: $10 of $20, 1 purchase. This week: $20.'))
  assert.ok(email.text.includes('- <b>Food</b>: $10 of $20, 1 purchase. This week: $20.'))
})
