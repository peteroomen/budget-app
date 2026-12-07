import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { weeklyEmailConfig } from '@/lib/email/config'
import { resendSender } from '@/lib/email/resend'
import { runWeeklyEmails } from '@/lib/email/send'
import { weeklyEmailRepo } from '@/lib/email/supabase-repo'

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

  const config = weeklyEmailConfig()
  if (!config)
    return Response.json(
      { status: 'disabled' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    )

  const force = new URL(request.url).searchParams.get('force') === '1'

  try {
    const db = createClient(config.url, config.serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const result = await runWeeklyEmails({
      repo: weeklyEmailRepo(db),
      send: resendSender(config.apiKey, config.from),
      appUrl: config.appUrl,
      force,
    })
    const failed = result.households.some(
      (h) => h.status === 'error' || h.status === 'snapshot_error'
    )
    return Response.json(result, {
      status: failed ? 503 : 200,
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch {
    return Response.json(
      { error: 'Weekly email unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
