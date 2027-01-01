import { createClient } from '@supabase/supabase-js'
import { MAX_PHOTOS_BYTES, photosFromForm } from '@/lib/receipts/photos'
import { scanReceipt } from '@/lib/receipts/scan'

export const runtime = 'nodejs'
export const maxDuration = 120

const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

function reply(status: number, body: object) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/**
 * Scans a receipt for another of our apps (Forkcast), whose server forwards the user's own
 * Supabase session token. Both apps share one Supabase project. See ADR 012.
 */
export async function POST(request: Request) {
  const token = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token || token.length > 8192 || !JWT.test(token))
    return reply(401, { error: 'Unauthorised' })
  if (Number(request.headers.get('content-length') ?? 0) > MAX_PHOTOS_BYTES + 100_000)
    return reply(413, { error: 'Those photos are too large. Try fewer.' })

  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    }
  )
  const { data, error } = await db.auth.getClaims(token)
  const claims = data?.claims as Record<string, unknown> | undefined
  // Connector tokens carry a client_id and are read-only (ADR 010).
  if (error || !claims || claims.role !== 'authenticated' || claims.client_id || !claims.sub)
    return reply(401, { error: 'Unauthorised' })

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return reply(400, { error: 'Send photos as form data.' })
  }
  const input = await photosFromForm(form)
  if ('error' in input) return reply(400, { error: input.error })
  const result = await scanReceipt(db, String(claims.sub), input.photos)
  return result.error === null ? reply(200, result.data) : reply(503, { error: result.error })
}
