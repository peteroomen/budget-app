import { createClient } from '@supabase/supabase-js'
import { emailServiceConfig } from '@/lib/email/config'

export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function page(title: string, body: string, appUrl: string, status: number): Response {
  const home = appUrl || '/'
  const html = `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${title}</title></head>
<body style="margin:0;background:#f6f5f2;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1c1c">
<div style="max-width:480px;margin:48px auto;padding:24px;text-align:center">
  <h1 style="font-size:20px">${title}</h1>
  <p style="font-size:15px;color:#4b4b4b">${body}</p>
  <p style="margin-top:24px"><a href="${home}" style="color:#1c1c1c">Open Tide</a></p>
</div></body></html>`
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export async function GET(request: Request) {
  const config = emailServiceConfig()
  if (!config) return new Response('Unavailable', { status: 503 })

  const token = new URL(request.url).searchParams.get('token')
  if (!token || !UUID.test(token)) {
    return page('Link not recognised', 'This unsubscribe link is not valid.', config.appUrl, 400)
  }

  const db = createClient(config.url, config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await db
    .from('email_prefs')
    .update({ weekly_opt_in: false })
    .eq('unsubscribe_token', token)
    .select('user_id')

  if (error) {
    return page('Something went wrong', 'Please try again later.', config.appUrl, 503)
  }
  if (!data || data.length === 0) {
    return page('Link not recognised', 'This unsubscribe link is not valid.', config.appUrl, 404)
  }
  return page(
    'Unsubscribed',
    'You will no longer get the weekly Tide email. You can turn it back on in Settings.',
    config.appUrl,
    200
  )
}
