// Reading a long receipt with Claude can take a minute.
export const maxDuration = 120

import { ReceiptList } from '@/components/receipts/ReceiptList'
import { ReceiptScanner } from '@/components/receipts/ReceiptScanner'
import { getReceipts } from '@/lib/queries/receipts'

export default async function ReceiptsPage() {
  const { data: receipts, error } = await getReceipts()
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-display-h1 font-medium">Receipts</h1>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Scan a receipt and Tide files it when the bank transaction arrives.
        </p>
      </div>
      <ReceiptScanner />
      {error ? (
        <p role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      ) : (
        <ReceiptList receipts={receipts} />
      )}
    </div>
  )
}
