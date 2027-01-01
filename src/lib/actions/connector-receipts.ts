'use server'

import { revalidatePath } from 'next/cache'
import { mcpConfig } from '@/lib/mcp/config'
import { createClient } from '@/lib/supabase/server'

/** Lets the connected apps add and file receipts for this person, or stops them (ADR 013). */
export async function setConnectorReceipts(on: boolean): Promise<{ error: string | null }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Please sign in again.' }
  const config = mcpConfig()
  if (on && !config?.userIds.includes(user.id)) return { error: 'Claude is not connected to Tide.' }

  const { error } =
    on && config
      ? await supabase.from('connector_receipt_access').upsert(
          config.clientIds.map((client_id) => ({ user_id: user.id, client_id })),
          { onConflict: 'user_id,client_id', ignoreDuplicates: true }
        )
      : await supabase.from('connector_receipt_access').delete().eq('user_id', user.id)
  if (error) {
    console.error('[connector] receipts setting:', error.message)
    return { error: 'Please try again.' }
  }
  revalidatePath('/settings')
  return { error: null }
}
