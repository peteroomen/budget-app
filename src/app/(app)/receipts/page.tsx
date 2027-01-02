// Reading a long receipt with Claude can take a minute.
export const maxDuration = 120

import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { ReceiptList } from '@/components/receipts/ReceiptList'
import { ReceiptScanner } from '@/components/receipts/ReceiptScanner'
import { ReceiptSearch } from '@/components/receipts/ReceiptSearch'
import { getReceipts } from '@/lib/queries/receipts'
import { needsYou, searchReceipts } from '@/lib/receipts/browse'

interface Props {
  searchParams: Promise<{ q?: string | string[]; check?: string }>
}

export default async function ReceiptsPage({ searchParams }: Props) {
  const params = await searchParams
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, 60) : ''
  const { data, error } = await getReceipts(query)
  const { receipts, hits } = data
  const toCheck = receipts.filter(needsYou)
  const checking = !query && params.check === '1'
  const shown = query ? searchReceipts(receipts, hits, query) : checking ? toCheck : receipts

  return (
    <div className="max-w-2xl space-y-5">
      <ReceiptScanner>
        <h1 className="font-display text-display-h1 font-medium">Receipts</h1>
      </ReceiptScanner>
      {error && (
        <p role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      )}
      {receipts.length > 0 && <ReceiptSearch query={query} />}
      {checking ? (
        <div className="flex items-center justify-between text-body-sm">
          <p>{toCheck.length === 0 ? 'Nothing left to check' : `${toCheck.length} to check`}</p>
          <Link href="/receipts" className="py-2 text-primary hover:underline">
            Show all
          </Link>
        </div>
      ) : (
        !query &&
        toCheck.length > 0 && (
          <Link
            href={toCheck.length === 1 ? `/receipts/${toCheck[0]!.id}` : '/receipts?check=1'}
            className="flex items-center justify-between rounded-lg bg-warning/10 px-3.5 py-3 text-body-sm font-medium text-warning hover:bg-warning/15"
          >
            {toCheck.length} {toCheck.length === 1 ? 'receipt' : 'receipts'} to check
            <ChevronRight className="h-4 w-4" />
          </Link>
        )
      )}
      <ReceiptList receipts={shown} hits={hits} showTotals={!query && !checking} />
      {!error && shown.length === 0 && !checking && (
        <p className="py-8 text-center text-body-sm text-muted-foreground">
          {query
            ? `Nothing matches “${query}”.`
            : 'No receipts yet. Add one after your next shop, and Tide files it when the bank transaction arrives.'}
        </p>
      )}
    </div>
  )
}
