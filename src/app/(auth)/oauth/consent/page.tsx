import { redirect } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { approveConnector, denyConnector } from '@/lib/actions/connector-consent'
import { mcpConfig } from '@/lib/mcp/config'
import { AUTHORIZATION_ID, allowedRedirect, checkConsent } from '@/lib/mcp/consent'
import { createClient } from '@/lib/supabase/server'

const ERRORS: Record<string, string> = {
  expired: 'This request has expired. Start connecting again from Claude.',
  refused: 'Tide refused this request.',
  failed: 'Tide could not complete the approval. Please retry from Claude.',
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="font-display text-display-metric">{title}</CardTitle>
          <CardDescription>Tide · connected apps</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">{children}</CardContent>
      </Card>
    </div>
  )
}

/** Supabase OAuth 2.1 server authorization path. Signed-out users arrive via /login?next=. */
export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string; error?: string }>
}) {
  const { authorization_id: id, error: errorCode } = await searchParams
  if (typeof id !== 'string' || !AUTHORIZATION_ID.test(id))
    return <Shell title="Invalid request">This link is missing its authorization request.</Shell>
  const config = mcpConfig()
  const supabase = await createClient()
  const [{ data: userData }, { data: householdId }, { data: details, error }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc('get_my_household_id'),
    supabase.auth.oauth.getAuthorizationDetails(id),
  ])
  if (error || !details) return <Shell title="Request expired">{ERRORS.expired}</Shell>
  const userId = userData.user?.id ?? null

  // Already approved before: return straight to the app, but only for an allowed user.
  if (!('authorization_id' in details)) {
    const allowed =
      config &&
      userId &&
      config.userIds.includes(userId) &&
      householdId &&
      allowedRedirect(config, details.redirect_url)
    if (allowed) redirect(details.redirect_url)
    return <Shell title="Not allowed">Your account is not allowed to connect apps.</Shell>
  }

  const check = checkConsent(config, details, userId, householdId ?? null)
  const { data: household } = householdId
    ? await supabase.from('households').select('name').eq('id', householdId).maybeSingle()
    : { data: null }
  const appName = details.client.name || 'An app'
  return (
    <Shell title={check.ok ? `Connect ${appName}?` : 'Request refused'}>
      {errorCode && ERRORS[errorCode] && (
        <p role="alert" className="text-destructive">
          {ERRORS[errorCode]}
        </p>
      )}
      {check.ok ? (
        <>
          <p>
            <strong>{appName}</strong> wants <strong>read-only</strong> access to{' '}
            {household?.name ? <strong>{household.name}</strong> : 'your household'}: transactions,
            notes, categories, budgets, balances, receipts and import coverage.
          </p>
          <p className="text-muted-foreground">
            It cannot change anything in Tide unless you turn on receipts, transactions or budget
            caps from Claude in Settings. You can disconnect it in Claude at any time.
          </p>
        </>
      ) : (
        <p>{check.reason}</p>
      )}
      <div className="flex gap-2">
        {check.ok && (
          <form action={approveConnector} className="flex-1">
            <input type="hidden" name="authorization_id" value={id} />
            <Button type="submit" className="w-full">
              Allow read-only access
            </Button>
          </form>
        )}
        <form action={denyConnector} className="flex-1">
          <input type="hidden" name="authorization_id" value={id} />
          <Button type="submit" variant="outline" className="w-full">
            {check.ok ? 'Deny' : 'Return to the app'}
          </Button>
        </form>
      </div>
    </Shell>
  )
}
