import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { localPath } from '@/lib/utils/local-redirect'

const PUBLIC_PATHS = ['/login', '/auth/callback', '/auth/confirm']

// These endpoints authenticate themselves (cron secret, one-time token or bearer
// token) or are public metadata; they must not run through browser-cookie auth or
// redirect logged-out callers.
const SELF_AUTH_PATHS = [
  '/api/cron/',
  '/api/email/unsubscribe',
  '/api/mcp',
  '/api/receipts/scan',
  '/.well-known/oauth-protected-resource',
]

// SupabaseAuthClient extends GoTrueClient at runtime but certain build environments
// (Vercel + pnpm@10 strict isolation) fail to resolve the inherited getUser() method.
// We inline the minimal type we need rather than importing GoTrueClient, since
// re-exports from @supabase/auth-js through @supabase/supabase-js are unreliable there.
type AuthWithGetUser = {
  getUser: () => Promise<{ data: { user: object | null }; error: object | null }>
}

export async function updateSession(request: NextRequest) {
  if (SELF_AUTH_PATHS.some((p) => request.nextUrl.pathname.startsWith(p)))
    return NextResponse.next({ request })

  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: CookieOptions }>) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) => {
            if (options) {
              supabaseResponse.cookies.set(name, value, options)
            } else {
              supabaseResponse.cookies.set(name, value)
            }
          })
        },
      },
    }
  )

  const {
    data: { user },
  } = await (supabase.auth as unknown as AuthWithGetUser).getUser()

  const { pathname } = request.nextUrl
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p))
  const isRoot = pathname === '/'

  if (!user && !isPublic && !isRoot) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    // Return to the page after sign-in, e.g. the connector consent page.
    if (request.method === 'GET')
      url.searchParams.set('next', `${pathname}${request.nextUrl.search}`)
    return NextResponse.redirect(url)
  }

  if (user && pathname === '/login') {
    const url = request.nextUrl.clone()
    const next = new URL(localPath(request.nextUrl.searchParams.get('next')), request.url)
    url.pathname = next.pathname
    url.search = next.search
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
