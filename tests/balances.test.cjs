const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  dailyAnchors,
  latestBalance,
  reconcile,
  isStale,
} = require('../src/lib/finance/balances.ts')
const { parseAccount, parseBalance } = require('../src/lib/bank/akahu.ts')

const point = (date, cents, source = 'manual', extra = {}) => ({
  id: `${source}-${date}`,
  account_id: 'acc',
  as_of: `${date}T10:59:59.000Z`,
  as_of_date: date,
  balance_cents: cents,
  available_cents: null,
  source,
  note: null,
  ...extra,
})
const tx = (date, amount, account = 'acc') => ({ account_id: account, date, amount_cents: amount })

test('reconciles exactly when transactions, including transfers, explain the change', () => {
  const spans = reconcile(
    [point('2026-06-30', 100000), point('2026-07-31', 70000)],
    [
      tx('2026-06-30', -999), // on the anchor day: already in the opening balance
      tx('2026-07-01', -50000), // spending
      tx('2026-07-15', -30000), // transfer to savings still moves cash
      tx('2026-07-20', 50000), // pay
      tx('2026-08-01', -1), // after the closing anchor
      tx('2026-07-10', -12345, 'other'), // another account
    ]
  )
  assert.equal(spans.length, 1)
  assert.equal(spans[0].transaction_count, 3)
  assert.equal(spans[0].expected_cents, 70000)
  assert.equal(spans[0].unexplained_cents, 0)
  assert.equal(spans[0].status, 'ok')
})

test('a missing statement month shows as an unexplained gap; $1 is tolerated', () => {
  const points = [point('2026-08-31', 100000), point('2026-10-31', 40000)]
  const missing = reconcile(points, [tx('2026-08-15', -1)])
  assert.equal(missing[0].unexplained_cents, -60000)
  assert.equal(missing[0].status, 'gap')
  const close = reconcile(points, [tx('2026-09-15', -59900)])
  assert.equal(close[0].unexplained_cents, -100)
  assert.equal(close[0].status, 'small')
  const duplicated = reconcile(points, [tx('2026-09-15', -60000), tx('2026-09-15', -60000)])
  assert.equal(duplicated[0].unexplained_cents, 60000)
  assert.equal(duplicated[0].status, 'gap')
})

test('pending on a bank-feed point widens the tolerance by available minus current', () => {
  const points = [
    point('2026-12-01', 100000),
    point('2026-12-08', 90000, 'akahu', { available_cents: 85000 }),
  ]
  const spans = reconcile(points, [tx('2026-12-05', -5000)])
  assert.equal(spans[0].unexplained_cents, -5000)
  assert.equal(spans[0].pending_allowance_cents, 5000)
  assert.equal(spans[0].status, 'small')
})

test('one anchor per day prefers the bank feed; latest and staleness', () => {
  const manual = point('2026-12-08', 1)
  const bank = point('2026-12-08', 2, 'akahu')
  assert.deepEqual(
    dailyAnchors([bank, manual, point('2026-12-01', 3)]).map((p) => p.balance_cents),
    [3, 2]
  )
  assert.equal(latestBalance([manual, bank]).source, 'akahu')
  assert.equal(latestBalance([]), null)
  const now = Date.parse('2026-12-10T12:00:00Z')
  assert.equal(isStale(bank, now), true)
  assert.equal(isStale(manual, now), false)
})

test('Akahu balances parse to signed cents and never break account parsing', () => {
  const account = {
    _id: 'acc_one',
    name: 'Everyday',
    connection: { name: 'ANZ' },
    type: 'CHECKING',
    balance: { currency: 'NZD', current: -12.5, available: 487.5, limit: 500 },
    attributes: ['TRANSACTIONS'],
    status: 'ACTIVE',
    refreshed: { balance: '2026-12-08T05:10:00Z', transactions: '2026-12-08T05:00:00Z' },
  }
  assert.deepEqual(parseAccount(account).balance, {
    currentCents: -1250,
    availableCents: 48750,
    asOf: '2026-12-08T05:10:00.000Z',
  })
  assert.equal(
    parseBalance({ ...account, refreshed: { transactions: '2026-12-08T05:00:00Z' } }).asOf,
    '2026-12-08T05:00:00.000Z'
  )
  assert.equal(
    parseBalance({ ...account, balance: { currency: 'NZD', current: 1 } }).availableCents,
    null
  )
  for (const balance of [
    { currency: 'NZD' },
    { currency: 'NZD', current: 1.234 },
    { currency: 'NZD', current: Infinity },
    { currency: 'NZD', current: '12.00' },
    { currency: 'NZD', current: 1e12 },
  ]) {
    assert.equal(parseBalance({ ...account, balance }), null)
    assert.equal(parseAccount({ ...account, balance }).balance, null)
  }
  assert.equal(parseBalance({ ...account, refreshed: undefined }), null)
  assert.equal(parseBalance({ ...account, refreshed: { balance: 'bad' } }), null)
})
