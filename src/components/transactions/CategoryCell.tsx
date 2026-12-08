'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { Select, SelectTrigger, SelectValue } from '@/components/ui/select'
import { deleteMerchantMapping } from '@/lib/actions/merchant-map'
import type { Category } from '@/types'
import { CategoryLabel, CategoryOptions } from './CategoryOptions'
import { UNCATEGORISED_VALUE, useTransactionCategory } from './useTransactionCategory'

interface Props {
  transactionId: string
  merchantName: string | null
  categoryId: string | null
  hasMerchantMapping: boolean
  categories: Category[]
}

export function CategoryCell({
  transactionId,
  merchantName,
  categoryId,
  hasMerchantMapping,
  categories,
}: Props) {
  const {
    categoryId: shownCategoryId,
    isPending: isSaving,
    setCategory,
  } = useTransactionCategory(transactionId, merchantName, categoryId)
  const [isForgetting, startForget] = useTransition()
  const isPending = isSaving || isForgetting

  function handleForgetMapping() {
    if (!merchantName) return
    startForget(async () => {
      const result = await deleteMerchantMapping(merchantName)
      if (result.error) toast.error(result.error)
    })
  }

  const selectedCategory = categories.find((c) => c.id === shownCategoryId)

  return (
    <div className={`flex items-center gap-1 ${isPending ? 'opacity-50' : ''}`}>
      <Select
        value={shownCategoryId ?? UNCATEGORISED_VALUE}
        onValueChange={setCategory}
        disabled={isPending}
      >
        <SelectTrigger className="h-7 text-xs w-44 border-transparent hover:border-input focus:border-input transition-colors">
          <SelectValue>
            <CategoryLabel category={selectedCategory} />
          </SelectValue>
        </SelectTrigger>
        <CategoryOptions categories={categories} />
      </Select>

      {hasMerchantMapping && merchantName && (
        <button
          type="button"
          onClick={handleForgetMapping}
          disabled={isPending}
          title={`Forget mapping for "${merchantName}"`}
          className="text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50 flex-shrink-0"
          aria-label={`Forget merchant mapping for ${merchantName}`}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      )}
    </div>
  )
}
