/** Reject authority/user-info tricks, protocol-relative URLs and backslash normalization. */
export function localRedirect(next: string | null, origin: string): string {
  if (!next?.startsWith('/') || next.startsWith('//') || next.includes('\\'))
    return `${origin}/dashboard`
  try {
    const target = new URL(next, origin)
    return target.origin === origin ? target.href : `${origin}/dashboard`
  } catch {
    return `${origin}/dashboard`
  }
}

/** A same-site path for post-login redirects, or /dashboard. */
export function localPath(next: unknown): string {
  if (typeof next !== 'string' || next.length > 2048) return '/dashboard'
  const origin = 'https://tide.invalid'
  const target = localRedirect(next, origin)
  const path = target.slice(origin.length)
  return path.startsWith('/') ? path : '/dashboard'
}
