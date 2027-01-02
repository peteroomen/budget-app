/** What a person can let connected apps do, and the table that holds each permission. */
export const ACCESS_TABLES = {
  receipts: 'connector_receipt_access',
  budgets: 'connector_budget_access',
  transactions: 'connector_transaction_access',
} as const
export type ConnectorPermission = keyof typeof ACCESS_TABLES

/** Which connected apps have a permission, compared with the ones that are set up. */
export type ConnectorAccess = 'off' | 'some' | 'on'

/**
 * Anything still allowed is never 'off', even an app that has since been removed from the setup,
 * because the database goes by the grant alone. So there is always a switch to turn it off with.
 */
export function connectorAccess(granted: string[], clientIds: string[]): ConnectorAccess {
  if (granted.length === 0) return 'off'
  return clientIds.every((id) => granted.includes(id)) ? 'on' : 'some'
}
