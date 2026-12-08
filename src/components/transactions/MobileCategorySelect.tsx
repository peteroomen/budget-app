'use client'

import { Select, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { Category } from '@/types'
import { CategoryOptions } from './CategoryOptions'
import { UNCATEGORISED_VALUE, useTransactionCategory } from './useTransactionCategory'

interface Props {
  transactionId: string
  merchantName: string | null
  merchantLabel: string
  categoryId: string | null
  categories: Category[]
}

/** Tappable category label for a mobile transaction row. */
export function MobileCategorySelect({
  transactionId,
  merchantName,
  merchantLabel,
  categoryId,
  categories,
}: Props) {
  const {
    categoryId: shownCategoryId,
    isPending,
    setCategory,
  } = useTransactionCategory(transactionId, merchantName, categoryId)
  const selected = categories.find((c) => c.id === shownCategoryId)

  return (
    <Select
      value={shownCategoryId ?? UNCATEGORISED_VALUE}
      onValueChange={setCategory}
      disabled={isPending}
    >
      <SelectTrigger
        aria-label={`Change category for ${merchantLabel}`}
        className={cn(
          '-my-1.5 h-auto w-auto max-w-full justify-start gap-1 rounded-sm border-0 bg-transparent px-0 py-1.5',
          'text-muted-foreground focus:ring-1 focus:ring-offset-0',
          '[&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0',
          isPending && 'opacity-50'
        )}
      >
        <SelectValue>
          {/* Plain className: tailwind-merge drops `text-label` next to a text colour. */}
          <span className="block truncate text-label leading-snug">
            {selected?.name ?? 'Uncategorised'}
          </span>
        </SelectValue>
      </SelectTrigger>
      <CategoryOptions categories={categories} className="max-h-[60vh]" />
    </Select>
  )
}
