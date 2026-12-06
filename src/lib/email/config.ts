/** No credentials reach client components or previews. Mirrors bankConfig. */
export function weeklyEmailConfig(requireScheduled = true) {
  const {
    WEEKLY_EMAIL_ENABLED,
    CRON_SECRET,
    VERCEL_ENV,
    RESEND_API_KEY,
    EMAIL_FROM,
    APP_BASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL,
  } = process.env
  if (
    (requireScheduled && (WEEKLY_EMAIL_ENABLED !== 'true' || !CRON_SECRET)) ||
    VERCEL_ENV !== 'production' ||
    !RESEND_API_KEY ||
    !EMAIL_FROM ||
    !APP_BASE_URL ||
    !SUPABASE_SERVICE_ROLE_KEY ||
    !NEXT_PUBLIC_SUPABASE_URL
  )
    return null
  return {
    apiKey: RESEND_API_KEY,
    from: EMAIL_FROM,
    appUrl: APP_BASE_URL.replace(/\/$/, ''),
    serviceKey: SUPABASE_SERVICE_ROLE_KEY,
    url: NEXT_PUBLIC_SUPABASE_URL,
  }
}

/** Service-role access for the unsubscribe route, which must work without the send flag. */
export function emailServiceConfig() {
  const { SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_URL, APP_BASE_URL } = process.env
  if (!SUPABASE_SERVICE_ROLE_KEY || !NEXT_PUBLIC_SUPABASE_URL) return null
  return {
    serviceKey: SUPABASE_SERVICE_ROLE_KEY,
    url: NEXT_PUBLIC_SUPABASE_URL,
    appUrl: (APP_BASE_URL ?? '').replace(/\/$/, ''),
  }
}
