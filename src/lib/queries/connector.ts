import { mcpConfig } from '@/lib/mcp/config'
import { receiptAccess, type ReceiptAccess } from '@/lib/mcp/receipt-access'
import { createClient } from '@/lib/supabase/server'

/**
 * Whether Claude may add receipts for this person. Null when there is nothing to show: the
 * connector is not set up for them, and no app still has permission.
 */
export async function getConnectorReceiptAccess(
  userId: string | undefined
): Promise<ReceiptAccess | null> {
  if (!userId) return null
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('connector_receipt_access')
    .select('client_id')
    .eq('user_id', userId)
  if (error) {
    console.error('getConnectorReceiptAccess:', error.message)
    return null
  }
  const config = mcpConfig()
  const access = receiptAccess(
    data.map((row) => row.client_id as string),
    config?.clientIds ?? []
  )
  return access === 'off' && !config?.userIds.includes(userId) ? null : access
}
