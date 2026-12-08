import { mcpConfig } from '@/lib/mcp/config'
import { mcpResourceUrl } from '@/lib/mcp/resource'

/**
 * OAuth protected-resource metadata (RFC 9728) for the MCP endpoint. Served at the root
 * and at the path-suffixed form (/.well-known/oauth-protected-resource/api/mcp/mcp).
 */
export function GET(request: Request) {
  const config = mcpConfig()
  if (!config) return new Response('Not found', { status: 404 })
  return Response.json(
    {
      resource: mcpResourceUrl(request),
      authorization_servers: [config.issuer],
      bearer_methods_supported: ['header'],
      resource_name: 'Tide',
    },
    { headers: { 'Cache-Control': 'public, max-age=3600' } }
  )
}
