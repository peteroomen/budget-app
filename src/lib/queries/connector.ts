import { mcpConfig } from '@/lib/mcp/config'
import { createClient } from '@/lib/supabase/server'

/**
 * Whether Claude may add receipts for this person: null when the connector is off or not
 * allowed for them, so there is nothing to show.
 */
export async function getConnectorReceiptAccess(
  userId: string | undefined
): Promise<boolean | null> {
  const config = mcpConfig()
  if (!config || !userId || !config.userIds.includes(userId)) return null
  const supabase = await createClient()
  const { data, error } = await supabase.from('connector_receipt_access').select('client_id')
  if (error) {
    console.error('getConnectorReceiptAccess:', error.message)
    return null
  }
  const allowed = new Set(data.map((row) => row.client_id as string))
  return config.clientIds.every((id) => allowed.has(id))
}
