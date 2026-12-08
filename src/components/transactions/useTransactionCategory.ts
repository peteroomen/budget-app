'use client'

import { useOptimistic, useTransition } from 'react'
import { toast } from 'sonner'
import { setCategoryOverride } from '@/lib/actions/transactions'

/** Select value used for "Uncategorised" (Radix Select disallows an empty string). */
export const UNCATEGORISED_VALUE = 'none'

/**
 * Shared category-change behaviour for the desktop table and the mobile list.
 * Calls the `set_transaction_category` RPC via the server action, which marks the
 * category as manual, updates merchant memory and revalidates the layout.
 *
 * `categoryId` is shown optimistically until the server data refreshes (or the
 * write fails, in which case it falls back to the saved value).
 */
export function useTransactionCategory(
  transactionId: string,
  merchantName: string | null,
  savedCategoryId: string | null
) {
  const [isPending, startTransition] = useTransition()
  const [categoryId, setOptimisticCategoryId] = useOptimistic(savedCategoryId)

  function setCategory(value: string) {
    const nextId = value === UNCATEGORISED_VALUE ? null : value
    startTransition(async () => {
      setOptimisticCategoryId(nextId)
      const result = await setCategoryOverride(transactionId, merchantName, nextId)
      if (result.error) toast.error(result.error)
    })
  }

  return { categoryId, isPending, setCategory }
}
