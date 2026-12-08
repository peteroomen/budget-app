/** Claude's OAuth redirect for custom connectors (claude.com/docs/connectors/custom). */
export const CLAUDE_REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback'

export interface McpConfig {
  supabaseUrl: string
  anonKey: string
  /** Supabase Auth issuer, e.g. https://<ref>.supabase.co/auth/v1 */
  issuer: string
  clientIds: string[]
  userIds: string[]
  redirectUris: string[]
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
}

/**
 * The connector is off unless both allowlists are set (ADR 010). There is no default
 * client or user: an empty list means nobody can connect.
 */
export function mcpConfig(env: NodeJS.ProcessEnv = process.env): McpConfig | null {
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '')
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const clientIds = list(env.MCP_ALLOWED_CLIENT_IDS)
  const userIds = list(env.MCP_ALLOWED_USER_IDS)
  if (!supabaseUrl || !anonKey || !clientIds.length || !userIds.length) return null
  const redirectUris = list(env.MCP_ALLOWED_REDIRECT_URIS)
  return {
    supabaseUrl,
    anonKey,
    issuer: `${supabaseUrl}/auth/v1`,
    clientIds,
    userIds,
    redirectUris: redirectUris.length ? redirectUris : [CLAUDE_REDIRECT_URI],
  }
}
