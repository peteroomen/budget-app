const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

// The Supabase client must never be created while push is off or outside the window.
let clients = 0
let goalRows = [{ household_id: 'h1' }]
const sbPath = require.resolve('@supabase/supabase-js')
require.cache[sbPath] = {
  id: sbPath,
  filename: sbPath,
  loaded: true,
  exports: {
    createClient: () => {
      clients += 1
      const q = {
        select: () => q,
        is: async () => ({ data: goalRows, error: null }),
      }
      return { from: () => q }
    },
  },
}

const service = require('../src/lib/push/service.ts')

const PUSH_ENV = {
  PUSH_NOTIFICATIONS_ENABLED: 'true',
  VERCEL_ENV: 'production',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:test@example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  NEXT_PUBLIC_SUPABASE_URL: 'https://db.test',
}

function withEnv(env, fn) {
  const before = {}
  for (const k of Object.keys(PUSH_ENV)) before[k] = process.env[k]
  for (const k of Object.keys(PUSH_ENV)) {
    if (env[k] === undefined) delete process.env[k]
    else process.env[k] = env[k]
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })
}

const SUNDAY_EVENING = new Date('2026-12-06T04:30:00Z') // 5:30pm NZDT

test('nothing is sent while push is off', async () => {
  for (const env of [{}, { ...PUSH_ENV, PUSH_NOTIFICATIONS_ENABLED: 'false' }]) {
    await withEnv(env, async () => {
      clients = 0
      assert.deepEqual(await service.runFocusWeeklyPush(SUNDAY_EVENING), { status: 'disabled' })
      assert.deepEqual(
        await service.evaluateHouseholdPush({
          householdId: 'h1',
          sinceIso: 'x',
          now: SUNDAY_EVENING,
        }),
        { status: 'disabled' }
      )
      assert.equal(clients, 0)
    })
  }
})

test('the weekly run does nothing outside Sunday evening', async () => {
  await withEnv(PUSH_ENV, async () => {
    clients = 0
    const saturday = new Date('2026-12-05T04:30:00Z')
    assert.deepEqual(await service.runFocusWeeklyPush(saturday), { status: 'not_due' })
    assert.equal(clients, 0)
  })
})

test('the weekly run with no focus goals reaches no household', async () => {
  await withEnv(PUSH_ENV, async () => {
    goalRows = []
    const out = await service.runFocusWeeklyPush(SUNDAY_EVENING)
    assert.deepEqual(out, { status: 'ok', households: [] })
    goalRows = [{ household_id: 'h1' }]
  })
})

test('focus-weekly cron self-authenticates and fails closed', async () => {
  let result = { status: 'disabled' }
  const servicePath = path.resolve('src/lib/push/service.ts')
  const real = require.cache[servicePath]
  require.cache[servicePath] = {
    ...real,
    exports: {
      runFocusWeeklyPush: async () => {
        if (result === 'throw') throw new Error('private household payload')
        return result
      },
    },
  }
  const { GET } = require('../src/app/api/cron/focus-weekly/route.ts')
  const req = (value) =>
    new Request('https://fixture.test/api/cron/focus-weekly', {
      headers: value ? { authorization: value } : {},
    })
  const before = process.env.CRON_SECRET
  try {
    delete process.env.CRON_SECRET
    assert.equal((await GET(req('Bearer '))).status, 401)
    process.env.CRON_SECRET = 'synthetic-cron-secret'
    for (const value of [undefined, 'Bearer wrong', 'Bearer synthetic-cron-secrex'])
      assert.equal((await GET(req(value))).status, 401)

    const ok = 'Bearer synthetic-cron-secret'
    const disabled = await GET(req(ok))
    assert.equal(disabled.status, 200)
    assert.equal((await disabled.json()).status, 'disabled')

    result = { status: 'ok', households: [{ householdId: 'h1', status: 'ok', sent: 2 }] }
    assert.equal((await GET(req(ok))).status, 200)

    result = { status: 'ok', households: [{ householdId: 'h1', status: 'snapshot_error' }] }
    assert.equal((await GET(req(ok))).status, 503)

    result = 'throw'
    const failure = await GET(req(ok))
    assert.equal(failure.status, 503)
    assert.ok(!(await failure.text()).includes('private household'))
  } finally {
    require.cache[servicePath] = real
    if (before === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = before
  }
})

test('the cron is scheduled for Sunday afternoon UTC (Sunday 4–5pm or 5–6pm in Auckland)', () => {
  const crons = require('../src/vercel.json').crons
  const entry = crons.find((c) => c.path === '/api/cron/focus-weekly')
  assert.equal(entry.schedule, '0 4 * * 0')
  // Hobby plan: every cron runs at most once a day.
  for (const c of crons) assert.match(c.schedule, /^\d+ \d+ /)
})
