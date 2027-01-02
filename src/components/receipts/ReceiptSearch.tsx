'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'

export function ReceiptSearch({ query }: { query: string }) {
  const router = useRouter()
  const [value, setValue] = useState(query)
  const [pending, start] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  function search(next: string) {
    setValue(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const q = next.trim()
      start(() => router.replace(q ? `/receipts?q=${encodeURIComponent(q)}` : '/receipts'))
    }, 300)
  }

  return (
    <div className="relative" aria-busy={pending}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        aria-label="Search receipts"
        placeholder="Search for a shop or item"
        className="h-11 pl-9 text-base md:text-[13px]"
        maxLength={60}
        value={value}
        onChange={(e) => search(e.target.value)}
      />
    </div>
  )
}
