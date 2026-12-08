export const MCP_PATH = '/api/mcp/mcp'
export const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource'

/** Absolute MCP endpoint URL on the origin that served this request. */
export function mcpResourceUrl(request: Request): string {
  return new URL(MCP_PATH, request.url).href
}

export function resourceMetadataUrl(request: Request): string {
  return new URL(RESOURCE_METADATA_PATH, request.url).href
}
