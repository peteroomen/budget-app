import { timingSafeEqual } from 'node:crypto'
import { runFocusWeeklyPush } from '@/lib/push/service'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * Sunday-evening focus recap push. Vercel calls it weekly (src/vercel.json); the service checks
 * it's Sunday from 4pm in Pacific/Auckland and does nothing while push is off.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  const received = request.headers.get('authorization') ?? ''
  const expected = `Bearer ${secret ?? ''}`
  if (
    !secret ||
    Buffer.byteLength(received) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(received), Buffer.from(expected))
  )
    return Response.json({ error: 'Unauthorised' }, { status: 401 })
  try {
    const result = await runFocusWeeklyPush()
    const failed =
      result.status === 'query_error' ||
      (result.households ?? []).some((h) => h.status !== 'ok' && h.status !== 'disabled')
    return Response.json(result, {
      status: failed ? 503 : 200,
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch {
    return Response.json(
      { error: 'Focus push unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
