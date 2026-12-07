const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const TOKEN = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e'
const calls = []
let rows = [{ user_id: 'u1' }]

function builder() {
  const q = {
    op: 'select',
    select() {
      return q
    },
    update(values) {
      q.op = 'update'
      q.values = values
      return q
    },
    eq(col, val) {
      q.filter = [col, val]
      return q
    },
    async maybeSingle() {
      calls.push({ op: q.op, filter: q.filter })
      return { data: rows[0] ?? null, error: null }
    },
    then(resolve) {
      calls.push({ op: q.op, values: q.values, filter: q.filter })
      return resolve({ data: rows, error: null })
    },
  }
  return q
}

require.cache[path.resolve('src/lib/email/config.ts')] = {
  id: path.resolve('src/lib/email/config.ts'),
  filename: path.resolve('src/lib/email/config.ts'),
  loaded: true,
  exports: {
    emailServiceConfig: () => ({ url: 'https://db.test', serviceKey: 'k', appUrl: 'https://app.test' }),
  },
}
require.cache[require.resolve('@supabase/supabase-js')] = {
  id: require.resolve('@supabase/supabase-js'),
  filename: require.resolve('@supabase/supabase-js'),
  loaded: true,
  exports: { createClient: () => ({ from: () => builder() }) },
}

const { GET, POST } = require('../src/app/api/email/unsubscribe/route.ts')
const url = (token) => `https://app.test/api/email/unsubscribe?token=${token}`

test('GET only shows a confirm form and never changes prefs', async () => {
  calls.length = 0
  const res = await GET(new Request(url(TOKEN)))
  assert.equal(res.status, 200)
  const html = await res.text()
  assert.match(html, /<form method="post" action="\/api\/email\/unsubscribe\?token=3f2b8c1e/)
  assert.ok(calls.every((c) => c.op !== 'update'))
})

test('POST unsubscribes, including a one-click request from a mail client', async () => {
  calls.length = 0
  const res = await POST(
    new Request(url(TOKEN), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    })
  )
  assert.equal(res.status, 200)
  assert.deepEqual(calls, [
    { op: 'update', values: { weekly_opt_in: false }, filter: ['unsubscribe_token', TOKEN] },
  ])
})

test('a malformed or unknown token is rejected without a write', async () => {
  calls.length = 0
  assert.equal((await GET(new Request(url('not-a-uuid')))).status, 400)
  assert.equal((await POST(new Request(url('<script>'), { method: 'POST' }))).status, 400)
  assert.equal(calls.length, 0)

  rows = []
  assert.equal((await GET(new Request(url(TOKEN)))).status, 404)
  assert.equal((await POST(new Request(url(TOKEN), { method: 'POST' }))).status, 404)
  rows = [{ user_id: 'u1' }]
})
