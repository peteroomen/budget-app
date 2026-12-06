'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

export async function setWeeklyEmailOptIn(optIn: boolean): Promise<{ error: string | null }> {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('household_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile?.household_id) return { error: 'No household found' }

  const { error } = await supabase
    .from('email_prefs')
    .upsert(
      { household_id: profile.household_id, user_id: user.id, weekly_opt_in: optIn },
      { onConflict: 'household_id,user_id' }
    )
  if (error) return { error: error.message }

  revalidatePath('/settings')
  return { error: null }
}
