import { mcpConfig } from '@/lib/mcp/config'
import {
  ACCESS_TABLES,
  connectorAccess,
  type ConnectorAccess,
  type ConnectorPermission,
} from '@/lib/mcp/access'
import { createClient } from '@/lib/supabase/server'

export interface ConnectorCapChange {
  id: string
  category: string
  old_cents: number | null
  new_cents: number
  created_at: string
  /** The cap is still what the app set, so it can be put back. */
  current: boolean
}

export interface ConnectorChange {
  id: string
  kind: 'categories' | 'note' | 'receipt'
  summary: string
  created_at: string
  undone_at: string | null
}

/**
 * Whether Claude has one permission from this person. Null when there is nothing to show: the
 * connector is not set up for them, and no app still has permission.
 */
export async function getConnectorAccess(
  permission: ConnectorPermission,
  userId: string | undefined
): Promise<ConnectorAccess | null> {
  if (!userId) return null
  const supabase = await createClient()
  const { data, error } = await supabase
    .from(ACCESS_TABLES[permission])
    .select('client_id')
    .eq('user_id', userId)
  if (error) {
    console.error(`getConnectorAccess ${permission}:`, error.message)
    return null
  }
  const config = mcpConfig()
  const access = connectorAccess(
    data.map((row) => row.client_id as string),
    config?.clientIds ?? []
  )
  return access === 'off' && !config?.userIds.includes(userId) ? null : access
}

/** The last few caps that an app changed in this household. */
export async function getConnectorCapChanges(): Promise<ConnectorCapChange[]> {
  const supabase = await createClient()
  const [changes, budgets] = await Promise.all([
    supabase
      .from('connector_budget_changes')
      .select('id, category_id, old_cents, new_cents, created_at, category:categories(name)')
      .order('created_at', { ascending: false })
      .limit(5)
      .returns<
        (Omit<ConnectorCapChange, 'category' | 'current'> & {
          category_id: string
          category: { name: string } | null
        })[]
      >(),
    supabase
      .from('budgets')
      .select('category_id, amount_cents')
      .returns<{ category_id: string; amount_cents: number }[]>(),
  ])
  if (changes.error || budgets.error) {
    console.error('getConnectorCapChanges:', (changes.error ?? budgets.error)?.message)
    return []
  }
  const caps = new Map(budgets.data.map((b) => [b.category_id, b.amount_cents]))
  const seen = new Set<string>()
  return changes.data.map(({ category_id, category, ...change }) => {
    const latest = !seen.has(category_id)
    seen.add(category_id)
    return {
      ...change,
      category: category?.name ?? 'Category',
      current: latest && caps.get(category_id) === change.new_cents,
    }
  })
}

/** The last few changes of these kinds that an app made in this household. */
export async function getConnectorChanges(
  kinds: ConnectorChange['kind'][]
): Promise<ConnectorChange[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('connector_changes')
    .select('id, kind, summary, created_at, undone_at')
    .in('kind', kinds)
    .order('created_at', { ascending: false })
    .limit(5)
    .returns<ConnectorChange[]>()
  if (error) {
    console.error('getConnectorChanges:', error.message)
    return []
  }
  return data
}
