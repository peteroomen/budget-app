import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { McpConfig } from './config'

export interface McpIdentity {
  token: string
  userId: string
  clientId: string
}

type Claims = Record<string, unknown>
export type ClaimsVerifier = (token: string) => Promise<Claims | null>

/** Verifies signature, expiry and issuer via Supabase (JWKS for asymmetric keys). */
export function supabaseVerifier(config: McpConfig): ClaimsVerifier {
  const client = createClient(config.supabaseUrl, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return async (token) => {
    const { data, error } = await client.auth.getClaims(token)
    if (error || !data?.claims) return null
    return data.claims as unknown as Claims
  }
}

const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

/**
 * Accepts only a valid Supabase OAuth access token issued to an allowed client for an
 * allowed user. Anything else returns null and the route answers 401.
 */
export async function verifyMcpToken(
  bearer: string | undefined,
  config: McpConfig,
  verify: ClaimsVerifier
): Promise<McpIdentity | null> {
  if (!bearer || bearer.length > 8192 || !JWT.test(bearer)) return null
  let claims: Claims | null
  try {
    claims = await verify(bearer)
  } catch {
    return null
  }
  if (!claims) return null
  const { sub, role, client_id: clientId, iss, exp } = claims
  if (
    typeof sub !== 'string' ||
    typeof clientId !== 'string' ||
    role !== 'authenticated' ||
    iss !== config.issuer ||
    typeof exp !== 'number' ||
    exp * 1000 <= Date.now() ||
    !config.clientIds.includes(clientId) ||
    !config.userIds.includes(sub)
  )
    return null
  return { token: bearer, userId: sub, clientId }
}

/** A per-request client that runs as the user: RLS and the read-only guard both apply. */
export function dbForToken(config: McpConfig, token: string): SupabaseClient {
  return createClient(config.supabaseUrl, config.anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
