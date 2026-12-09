const { test } = require('node:test')
const assert = require('node:assert/strict')
const { missingRanges } = require('../src/lib/finance/data-health.ts')
const { bankHealth } = require('../src/lib/bank/health.ts')
const { explainSpan } = require('../src/lib/finance/balance-explain.ts')

test('missing ranges find a statement gap but not holidays or the feed lag', () => {
  const dates = ['2026-10-14', '2026-11-02', '2026-11-03', '2026-11-08', '2026-11-09']
  assert.deepEqual(missingRanges(dates), [{ from: '2026-10-15', to: '2026-11-01', days: 18 }])
  assert.deepEqual(missingRanges([]), [])
})

test('bank health separates self-resolving states from ones that need the user', () => {
  const now = Date.parse('2026-12-10T00:00:00Z')
  const link = {
    enabled: true,
    error_code: null,
    last_recent_date: '2026-12-09',
    sync_pending: false,
    recent_refreshed_at: '2026-12-09T08:45:00Z',
  }
  assert.equal(bankHealth(link, now).severity, 'ok')
  const day2 = bankHealth({ ...link, recent_refreshed_at: '2026-12-08T08:00:00Z' }, now)
  assert.equal(day2.severity, 'info')
  const day4 = bankHealth({ ...link, recent_refreshed_at: '2026-12-06T08:00:00Z' }, now)
  assert.equal(day4.severity, 'action')
  assert.equal(bankHealth({ ...link, enabled: false }, now).severity, 'action')
  assert.equal(bankHealth({ ...link, error_code: 'reconnect' }, now).severity, 'action')
  assert.equal(bankHealth({ ...link, error_code: 'changed' }, now).severity, 'info')
  assert.equal(bankHealth({ ...link, error_code: 'mystery' }, now).severity, 'info')
})

test('span explanations name the direction and likely causes', () => {
  const span = (status, cents) => ({ status, unexplained_cents: cents })
  const up = explainSpan(span('gap', 150918))
  assert.match(up.summary, /went up \$1,509\.18/)
  assert.match(up.causes[0], /Money came in/)
  assert.match(explainSpan(span('gap', -800)).causes[0], /Spending/)
  assert.equal(explainSpan(span('waiting', 150918)).causes.length, 0)
  assert.equal(explainSpan(span('ok', 0)).label, 'Matches')
})
