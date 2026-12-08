import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { dbForToken, supabaseVerifier, verifyMcpToken } from '@/lib/mcp/auth'
import { mcpConfig } from '@/lib/mcp/config'
import { supabaseData } from '@/lib/mcp/data'
import { resourceMetadataUrl } from '@/lib/mcp/resource'
import { createMcpServer, type CallLogger } from '@/lib/mcp/server'
import { nzDate } from '@/lib/utils/month'

export const maxDuration = 30
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 64 * 1024

function unauthorized(request: Request, hadToken: boolean) {
  const challenge = [
    `Bearer resource_metadata="${resourceMetadataUrl(request)}"`,
    ...(hadToken ? ['error="invalid_token"'] : []),
  ].join(', ')
  return new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': challenge },
  })
}

/** Stateless Streamable HTTP: one server and transport per request, JSON responses. */
export async function POST(request: Request) {
  const config = mcpConfig()
  if (!config) return new Response('Not found', { status: 404 })
  const header = request.headers.get('authorization') ?? ''
  const bearer = /^Bearer (.+)$/i.exec(header)?.[1]
  const identity = await verifyMcpToken(bearer, config, supabaseVerifier(config))
  if (!identity) return unauthorized(request, Boolean(bearer))
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES)
    return new Response('Request too large', { status: 413 })

  const db = dbForToken(config, identity.token)
  const log: CallLogger = async (tool, params, status, rows, ms) => {
    const { error } = await db.rpc('log_mcp_call', {
      p_tool: tool,
      p_params: params,
      p_status: status,
      p_row_count: rows,
      p_duration_ms: ms,
    })
    if (error) console.error('[mcp] audit log:', error.message)
  }
  const server = createMcpServer(supabaseData(db), nzDate(), log)
  // No sessionIdGenerator: stateless mode, so no session store (and no Redis) is needed.
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  try {
    await server.connect(transport)
    return await transport.handleRequest(request, {
      authInfo: { token: identity.token, clientId: identity.clientId, scopes: [] },
    })
  } finally {
    await server.close()
  }
}

/** Stateless server: no standalone SSE stream and no sessions to delete. */
function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
export const GET = methodNotAllowed
export const DELETE = methodNotAllowed
