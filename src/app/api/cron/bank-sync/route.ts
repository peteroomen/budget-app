import { timingSafeEqual } from 'node:crypto'
import { logBankError, runBankSync } from '@/lib/bank/sync'
import { evaluateHouseholdPush } from '@/lib/push/service'

export const runtime = 'nodejs'
export const maxDuration = 60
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
    const result = await runBankSync()
    try {
      const householdId = process.env.AKAHU_HOUSEHOLD_ID
      if (householdId) {
        await evaluateHouseholdPush({
          householdId,
          sinceIso: new Date(Date.now() - 36 * 3600 * 1000).toISOString(),
        })
      }
    } catch {
      // Push must never break the sync response.
    }
    return Response.json(result, {
      status: result.results.some((r) => r.status === 'error') ? 503 : 200,
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    logBankError('cron sync', error)
    return Response.json(
      { error: 'Bank sync unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
