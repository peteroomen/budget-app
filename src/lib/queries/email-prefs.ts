import { createClient } from '@/lib/supabase/server'

export async function getWeeklyEmailOptIn(): Promise<boolean> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return true

  const { data: profile } = await supabase
    .from('profiles')
    .select('household_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile?.household_id) return true

  const { data } = await supabase
    .from('email_prefs')
    .select('weekly_opt_in')
    .eq('household_id', profile.household_id)
    .eq('user_id', user.id)
    .maybeSingle()

  return data?.weekly_opt_in ?? true
}
