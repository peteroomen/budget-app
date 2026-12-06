/** VAPID and service access for sending push. Mirrors weeklyEmailConfig. */
export function pushConfig(requireScheduled = true) {
  const {
    PUSH_NOTIFICATIONS_ENABLED,
    VERCEL_ENV,
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY,
    VAPID_SUBJECT,
    SUPABASE_SERVICE_ROLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL,
  } = process.env
  if (
    (requireScheduled && PUSH_NOTIFICATIONS_ENABLED !== 'true') ||
    VERCEL_ENV !== 'production' ||
    !VAPID_PUBLIC_KEY ||
    !VAPID_PRIVATE_KEY ||
    !VAPID_SUBJECT ||
    !SUPABASE_SERVICE_ROLE_KEY ||
    !NEXT_PUBLIC_SUPABASE_URL
  )
    return null
  return {
    publicKey: VAPID_PUBLIC_KEY,
    privateKey: VAPID_PRIVATE_KEY,
    subject: VAPID_SUBJECT,
    serviceKey: SUPABASE_SERVICE_ROLE_KEY,
    url: NEXT_PUBLIC_SUPABASE_URL,
  }
}
