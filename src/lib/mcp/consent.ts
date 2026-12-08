import type { McpConfig } from './config'

export interface ConsentRequest {
  client: { id: string; name: string }
  redirect_uri: string
  user: { id: string }
}

export type ConsentCheck = { ok: true } | { ok: false; reason: string }

export const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{8,128}$/

/** Every condition a connector approval needs (ADR 010). Pure, so it is unit-tested. */
export function checkConsent(
  config: McpConfig | null,
  request: ConsentRequest,
  sessionUserId: string | null,
  householdId: string | null
): ConsentCheck {
  if (!config) return { ok: false, reason: 'Connecting apps is not enabled for Tide.' }
  if (!sessionUserId || request.user.id !== sessionUserId)
    return { ok: false, reason: 'This request belongs to a different sign-in.' }
  if (!config.clientIds.includes(request.client.id))
    return { ok: false, reason: `${request.client.name || 'This app'} is not an allowed app.` }
  if (!config.redirectUris.includes(request.redirect_uri))
    return { ok: false, reason: 'The app asked to return to an address Tide does not allow.' }
  if (!config.userIds.includes(sessionUserId))
    return { ok: false, reason: 'Your account is not allowed to connect apps.' }
  if (!householdId) return { ok: false, reason: 'You need an active household first.' }
  return { ok: true }
}

/** The provider's final redirect must go back to an allowed client callback. */
export function allowedRedirect(config: McpConfig, url: string): boolean {
  try {
    const target = new URL(url)
    return config.redirectUris.some((uri) => {
      const allowed = new URL(uri)
      return target.origin === allowed.origin && target.pathname === allowed.pathname
    })
  } catch {
    return false
  }
}
