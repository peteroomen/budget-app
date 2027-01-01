/** Which connected apps may add receipts for a person, compared with the ones that are set up. */
export type ReceiptAccess = 'off' | 'some' | 'on'

/**
 * Anything still allowed is never 'off', even an app that has since been removed from the setup,
 * because the database goes by the grant alone. So there is always a switch to turn it off with.
 */
export function receiptAccess(granted: string[], clientIds: string[]): ReceiptAccess {
  if (granted.length === 0) return 'off'
  return clientIds.every((id) => granted.includes(id)) ? 'on' : 'some'
}
