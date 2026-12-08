const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mcpConfig, CLAUDE_REDIRECT_URI } = require('../src/lib/mcp/config.ts')
const { verifyMcpToken } = require('../src/lib/mcp/auth.ts')
const { checkConsent, allowedRedirect } = require('../src/lib/mcp/consent.ts')
const { localPath } = require('../src/lib/utils/local-redirect.ts')

const env = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://ref.supabase.co/',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon',
  MCP_ALLOWED_CLIENT_IDS: 'client-1, client-2',
  MCP_ALLOWED_USER_IDS: 'owner',
}
const config = mcpConfig(env)
const token = 'aaa.bbb.ccc'
const claims = (patch = {}) => ({
  sub: 'owner',
  role: 'authenticated',
  client_id: 'client-1',
  iss: 'https://ref.supabase.co/auth/v1',
  exp: Math.floor(Date.now() / 1000) + 600,
  ...patch,
})

test('connector config is off unless both allowlists are set', () => {
  assert.deepEqual(config.clientIds, ['client-1', 'client-2'])
  assert.equal(config.issuer, 'https://ref.supabase.co/auth/v1')
  assert.deepEqual(config.redirectUris, [CLAUDE_REDIRECT_URI])
  assert.equal(mcpConfig({ ...env, MCP_ALLOWED_USER_IDS: ' , ' }), null)
  assert.equal(mcpConfig({ ...env, MCP_ALLOWED_CLIENT_IDS: undefined }), null)
  assert.equal(mcpConfig({ ...env, NEXT_PUBLIC_SUPABASE_ANON_KEY: '' }), null)
})

test('only a live token for an allowed client and user is accepted', async () => {
  const ok = await verifyMcpToken(token, config, async () => claims())
  assert.deepEqual(ok, { token, userId: 'owner', clientId: 'client-1' })
  for (const patch of [
    { client_id: undefined }, // an ordinary app session token
    { client_id: 'someone-else' },
    { sub: 'megan' },
    { role: 'anon' },
    { iss: 'https://evil.example/auth/v1' },
    { exp: Math.floor(Date.now() / 1000) - 1 },
    { exp: undefined },
  ])
    assert.equal(await verifyMcpToken(token, config, async () => claims(patch)), null)
  assert.equal(await verifyMcpToken(token, config, async () => null), null)
  assert.equal(
    await verifyMcpToken(token, config, async () => {
      throw new Error('jwks down')
    }),
    null
  )
  for (const bad of [undefined, '', 'not-a-jwt', `${'a'.repeat(9000)}.b.c`])
    assert.equal(await verifyMcpToken(bad, config, async () => claims()), null)
})

test('consent needs the allowed client, callback, user and an active household', () => {
  const request = {
    client: { id: 'client-1', name: 'Claude' },
    redirect_uri: CLAUDE_REDIRECT_URI,
    user: { id: 'owner' },
  }
  assert.deepEqual(checkConsent(config, request, 'owner', 'house'), { ok: true })
  assert.equal(checkConsent(null, request, 'owner', 'house').ok, false)
  assert.equal(checkConsent(config, request, 'other', 'house').ok, false)
  assert.equal(checkConsent(config, { ...request, user: { id: 'megan' } }, 'megan', 'h').ok, false)
  assert.equal(
    checkConsent(config, { ...request, client: { id: 'x', name: 'X' } }, 'owner', 'h').ok,
    false
  )
  assert.equal(
    checkConsent(config, { ...request, redirect_uri: 'https://evil.example/cb' }, 'owner', 'h').ok,
    false
  )
  assert.equal(checkConsent(config, request, 'owner', null).ok, false)
  assert.equal(allowedRedirect(config, `${CLAUDE_REDIRECT_URI}?code=abc&state=x`), true)
  assert.equal(
    allowedRedirect(config, 'https://claude.ai.evil.example/api/mcp/auth_callback'),
    false
  )
  assert.equal(allowedRedirect(config, 'https://claude.ai/other?x=1'), false)
  assert.equal(allowedRedirect(config, 'not a url'), false)
})

test('post-login redirect stays on this site', () => {
  assert.equal(
    localPath('/oauth/consent?authorization_id=abc123'),
    '/oauth/consent?authorization_id=abc123'
  )
  for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil', 42])
    assert.equal(localPath(bad), '/dashboard')
})

test('protected-resource metadata points Claude at Supabase Auth', async () => {
  const before = { ...process.env }
  Object.assign(process.env, env)
  try {
    const { GET } = require('../src/app/.well-known/oauth-protected-resource/[[...path]]/route.ts')
    const body = await GET(
      new Request('https://tide.example/.well-known/oauth-protected-resource')
    ).json()
    assert.deepEqual(body.authorization_servers, ['https://ref.supabase.co/auth/v1'])
    assert.equal(body.resource, 'https://tide.example/api/mcp/mcp')
    delete process.env.MCP_ALLOWED_USER_IDS
    assert.equal(GET(new Request('https://tide.example/.well-known/x')).status, 404)
  } finally {
    process.env = before
  }
})
