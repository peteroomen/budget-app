const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

let cfg = null
let mode = 'ok'

function mock(rel, exports) {
  const p = path.resolve(rel)
  require.cache[p] = { id: p, filename: p, loaded: true, exports }
}

mock('src/lib/email/config.ts', { weeklyEmailConfig: () => cfg })
mock('src/lib/email/send.ts', {
  runWeeklyEmails: async () => {
    if (mode === 'throw') throw new Error('private recipient payload')
    return mode === 'error'
      ? { periodKey: '2026-W51', skippedWeekday: false, households: [{ householdId: 'h1', status: 'error', sent: 0, skipped: 0 }] }
      : { periodKey: '2026-W51', skippedWeekday: false, households: [{ householdId: 'h1', status: 'sent', sent: 1, skipped: 0 }] }
  },
})
mock('src/lib/email/supabase-repo.ts', { weeklyEmailRepo: () => ({}) })
mock('src/lib/email/resend.ts', { resendSender: () => async () => ({ ok: true }) })
const sb = path.dirname(require.resolve('@supabase/supabase-js'))
require.cache[require.resolve('@supabase/supabase-js')] = {
  id: sb,
  filename: require.resolve('@supabase/supabase-js'),
  loaded: true,
  exports: { createClient: () => ({}) },
}

const { GET } = require('../src/app/api/cron/weekly-email/route.ts')

const req = (value) =>
  new Request('https://fixture.test/api/cron/weekly-email', {
    headers: value ? { authorization: value } : {},
  })

test('weekly-email cron fails closed and never leaks recipient data', async () => {
  const before = process.env.CRON_SECRET
  try {
    delete process.env.CRON_SECRET
    assert.equal((await GET(req())).status, 401)

    process.env.CRON_SECRET = 'synthetic-cron-secret'
    for (const value of [undefined, 'Bearer wrong', 'Bearer synthetic-cron-secrex'])
      assert.equal((await GET(req(value))).status, 401)

    cfg = null
    const disabled = await GET(req('Bearer synthetic-cron-secret'))
    assert.equal(disabled.status, 200)
    assert.equal((await disabled.json()).status, 'disabled')

    cfg = { apiKey: 'k', from: 'f', appUrl: 'https://app.test', serviceKey: 's', url: 'https://db.test' }
    mode = 'ok'
    assert.equal((await GET(req('Bearer synthetic-cron-secret'))).status, 200)

    mode = 'error'
    assert.equal((await GET(req('Bearer synthetic-cron-secret'))).status, 503)

    mode = 'throw'
    const failure = await GET(req('Bearer synthetic-cron-secret'))
    assert.equal(failure.status, 503)
    assert.ok(!(await failure.text()).includes('private recipient'))
  } finally {
    if (before === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = before
  }
})
