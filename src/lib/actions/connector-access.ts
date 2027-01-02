'use server'

import { revalidatePath } from 'next/cache'
import { ACCESS_TABLES, type ConnectorPermission } from '@/lib/mcp/access'
import { mcpConfig } from '@/lib/mcp/config'
import { createClient } from '@/lib/supabase/server'

type ActionResult = { error: string | null }

/** Gives the connected apps one permission for this person, or takes it back (ADR 013 to 015). */
export async function setConnectorAccess(
  permission: ConnectorPermission,
  on: boolean
): Promise<ActionResult> {
  if (!Object.hasOwn(ACCESS_TABLES, permission)) return { error: 'Please try again.' }
  const table = ACCESS_TABLES[permission]
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Please sign in again.' }
  const config = mcpConfig()
  if (on && !config?.userIds.includes(user.id)) return { error: 'Claude is not connected to Tide.' }

  const { error } =
    on && config
      ? await supabase.from(table).upsert(
          config.clientIds.map((client_id) => ({ user_id: user.id, client_id })),
          { onConflict: 'user_id,client_id', ignoreDuplicates: true }
        )
      : await supabase.from(table).delete().eq('user_id', user.id)
  if (error) {
    console.error(`[connector] ${permission} setting:`, error.message)
    return { error: 'Please try again.' }
  }
  revalidatePath('/settings')
  return { error: null }
}

/** Puts back the cap that an app replaced, unless the cap has changed again since. */
export async function undoConnectorCap(changeId: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { data: change, error: readError } = await supabase
    .from('connector_budget_changes')
    .select('household_id, category_id, old_cents, new_cents')
    .eq('id', changeId)
    .maybeSingle<{
      household_id: string
      category_id: string
      old_cents: number | null
      new_cents: number
    }>()
  if (readError || !change) return { error: 'Please try again.' }

  const budgets = supabase.from('budgets')
  const write =
    change.old_cents === null
      ? budgets.delete()
      : budgets.update({ amount_cents: change.old_cents })
  const { data, error } = await write
    .eq('household_id', change.household_id)
    .eq('category_id', change.category_id)
    .eq('amount_cents', change.new_cents)
    .select('id')
  if (error) {
    console.error('[connector] undo cap:', error.message)
    return { error: 'Please try again.' }
  }
  if (data.length === 0) return { error: 'That cap has changed since. Set it on the Budgets page.' }
  revalidatePath('/settings')
  revalidatePath('/budgets')
  revalidatePath('/dashboard')
  return { error: null }
}

/** Puts back what an app changed. Anything that has changed again since stays as it is. */
export async function undoConnectorChange(
  changeId: string
): Promise<ActionResult & { kept: number }> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .rpc('undo_connector_change', { p_change: changeId })
    .single<{ restored: number; kept: number }>()
  if (error || !data) {
    console.error('[connector] undo change:', error?.message)
    return { error: 'Please try again.', kept: 0 }
  }
  if (data.restored === 0)
    return { error: 'That has changed since. Correct it in Tide.', kept: data.kept }
  revalidatePath('/', 'layout')
  return { error: null, kept: data.kept }
}
