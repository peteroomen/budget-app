'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { mcpConfig } from '@/lib/mcp/config'
import { AUTHORIZATION_ID, allowedRedirect, checkConsent } from '@/lib/mcp/consent'

function back(id: string, error: string): never {
  redirect(`/oauth/consent?authorization_id=${encodeURIComponent(id)}&error=${error}`)
}

/** Re-checks everything server-side; the page's checks are only for display. */
export async function approveConnector(formData: FormData): Promise<void> {
  const id = formData.get('authorization_id')
  if (typeof id !== 'string' || !AUTHORIZATION_ID.test(id)) redirect('/dashboard')
  const config = mcpConfig()
  const supabase = await createClient()
  const [{ data: userData }, { data: householdId }, { data: details, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc('get_my_household_id'),
    supabase.auth.oauth.getAuthorizationDetails(id),
  ])
  if (error || !details || !('authorization_id' in details)) back(id, 'expired')
  const check = checkConsent(config, details, userData.user?.id ?? null, householdId ?? null)
  if (!check.ok || !config) back(id, 'refused')
  const { data, error: approveError } = await supabase.auth.oauth.approveAuthorization(id, {
    skipBrowserRedirect: true,
  })
  if (approveError || !data || !allowedRedirect(config, data.redirect_url)) {
    console.error('[connector] approve failed:', approveError?.message ?? 'bad redirect')
    back(id, 'failed')
  }
  redirect(data.redirect_url)
}

export async function denyConnector(formData: FormData): Promise<void> {
  const id = formData.get('authorization_id')
  if (typeof id !== 'string' || !AUTHORIZATION_ID.test(id)) redirect('/dashboard')
  const config = mcpConfig()
  const supabase = await createClient()
  const { data, error } = await supabase.auth.oauth.denyAuthorization(id, {
    skipBrowserRedirect: true,
  })
  if (error) console.error('[connector] deny failed:', error.message)
  redirect(
    !error && data && config && allowedRedirect(config, data.redirect_url)
      ? data.redirect_url
      : '/dashboard'
  )
}
