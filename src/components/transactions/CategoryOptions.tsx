import { SelectContent, SelectItem } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { Category } from '@/types'
import { UNCATEGORISED_VALUE } from './useTransactionCategory'

function CategoryDot({ color }: { color: string | null }) {
  if (!color) return null
  return (
    <span
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
    />
  )
}

/** The trigger label: colour dot + category name, or "Uncategorised". */
export function CategoryLabel({
  category,
  className,
}: {
  category: Category | undefined
  className?: string
}) {
  if (!category) {
    return <span className={cn('text-muted-foreground', className)}>Uncategorised</span>
  }
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <CategoryDot color={category.color} />
      <span className="truncate">{category.name}</span>
    </span>
  )
}

/** Select options: "Uncategorised" plus every household category. */
export function CategoryOptions({
  categories,
  className,
}: {
  categories: Category[]
  className?: string
}) {
  return (
    <SelectContent className={className}>
      <SelectItem value={UNCATEGORISED_VALUE}>
        <span className="text-muted-foreground">Uncategorised</span>
      </SelectItem>
      {categories.map((cat) => (
        <SelectItem key={cat.id} value={cat.id}>
          <span className="flex items-center gap-1.5">
            <CategoryDot color={cat.color} />
            {cat.name}
          </span>
        </SelectItem>
      ))}
    </SelectContent>
  )
}
