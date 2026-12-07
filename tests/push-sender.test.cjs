const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const https = require('node:https')
const crypto = require('node:crypto')

// web-push always speaks HTTPS; send its request to a local plain-HTTP endpoint instead.
const realHttpsRequest = https.request
https.request = (options, cb) => http.request({ ...options, agent: undefined }, cb)
process.on('exit', () => {
  https.request = realHttpsRequest
})
const { generateVAPIDKeys } = require('web-push')
const { webPushSender } = require('../src/lib/push/sender.ts')

function endpointServer(status) {
  const requests = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      requests.push({ headers: req.headers, body: Buffer.concat(chunks) })
      res.writeHead(status)
      res.end()
    })
  })
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, requests, url: `http://127.0.0.1:${server.address().port}/push` })
    )
  )
}

function browserSubscription(endpoint) {
  const ecdh = crypto.createECDH('prime256v1')
  ecdh.generateKeys()
  return {
    id: 's1',
    endpoint,
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: crypto.randomBytes(16).toString('base64url'),
  }
}

test('the real web-push library sends a signed, encrypted request', async (t) => {
  const { server, requests, url } = await endpointServer(201)
  t.after(() => server.close())
  const vapid = generateVAPIDKeys()
  const send = webPushSender({ ...vapid, subject: 'mailto:test@example.test' })

  const res = await send(browserSubscription(url), { title: 'Tide', body: 'Test', url: '/', tag: 't' })

  assert.deepEqual(res, { ok: true })
  assert.equal(requests.length, 1)
  assert.match(requests[0].headers.authorization, /^vapid t=.+, k=/)
  assert.equal(requests[0].headers['content-encoding'], 'aes128gcm')
  assert.ok(requests[0].body.length > 0)
})

test('a 410 from the push service marks the subscription gone', async (t) => {
  const { server, url } = await endpointServer(410)
  t.after(() => server.close())
  const send = webPushSender({ ...generateVAPIDKeys(), subject: 'mailto:test@example.test' })

  const res = await send(browserSubscription(url), { title: 'Tide', body: 'x', url: '/', tag: 't' })

  assert.equal(res.ok, false)
  assert.equal(res.gone, true)
  assert.equal(res.error, 'push_410')
})

// The test loader's CJS interop hides this, but webpack resolves a default import of
// web-push 4 (ESM, named exports only) to undefined in production.
test('web-push is imported by name, never as a default', () => {
  assert.equal(require('web-push').default, undefined)
  const { execSync } = require('node:child_process')
  const hits = execSync(
    "grep -rlE --include='*.ts' --include='*.tsx' --exclude-dir=.next \"import [A-Za-z_$][A-Za-z0-9_$]* from 'web-push'\" src || true"
  )
    .toString()
    .trim()
  assert.equal(hits, '')
})

test('invalid VAPID keys throw at setup, before any send', () => {
  assert.throws(() =>
    webPushSender({ publicKey: 'bad', privateKey: 'bad', subject: 'mailto:test@example.test' })
  )
})
