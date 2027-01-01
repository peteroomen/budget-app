import Link from 'next/link'
import { ReceiptText } from 'lucide-react'

/** Shown on a transaction that has a receipt filed against it. */
export function ReceiptLink({
  receiptId,
  label,
}: {
  receiptId: string | undefined
  label: string
}) {
  if (!receiptId) return null
  return (
    <Link
      href={`/receipts/${receiptId}`}
      aria-label={`Receipt for ${label}`}
      title="Receipt"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-primary hover:bg-muted"
    >
      <ReceiptText className="h-4 w-4" />
    </Link>
  )
}
