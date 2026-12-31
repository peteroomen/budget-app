import { Skeleton } from '@/components/ui/skeleton'

export default function ReceiptsLoading() {
  return (
    <div className="max-w-2xl space-y-6">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-11 w-full sm:w-40" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}
