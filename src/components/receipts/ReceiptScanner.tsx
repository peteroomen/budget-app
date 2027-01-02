'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Camera, Plus, X } from 'lucide-react'
import { scanReceiptPhotos } from '@/lib/actions/receipts'
import { MAX_PHOTOS } from '@/lib/receipts/photos'
import { shrinkPhoto } from '@/lib/receipts/shrink'
import { Button } from '@/components/ui/button'

interface Picked {
  file: File
  url: string
}

/** The page heading with its Add button, and the chosen photos below. */
export function ReceiptScanner({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const urls = useRef<string[]>([])
  const [picked, setPicked] = useState<Picked[]>([])
  const [error, setError] = useState<string | null>(null)
  const [reading, start] = useTransition()

  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), [])

  function add(files: FileList | null) {
    setError(null)
    const next = Array.from(files ?? []).map((file) => ({ file, url: URL.createObjectURL(file) }))
    urls.current.push(...next.map((p) => p.url))
    if (picked.length + next.length > MAX_PHOTOS)
      setError(`Use ${MAX_PHOTOS} photos or fewer for one receipt.`)
    setPicked([...picked, ...next].slice(0, MAX_PHOTOS))
    if (input.current) input.current.value = ''
  }

  function read() {
    setError(null)
    start(async () => {
      try {
        const form = new FormData()
        for (const { file } of picked) form.append('photos', await shrinkPhoto(file, picked.length))
        const result = await scanReceiptPhotos(form)
        if (result.error !== null) return setError(result.error)
        router.push(`/receipts/${result.data.id}`)
      } catch {
        setError('Unable to read those photos. Please try again.')
      }
    })
  }

  return (
    <div className="space-y-3">
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label="Receipt photos"
        tabIndex={-1}
        onChange={(e) => add(e.target.files)}
      />
      <div className="flex items-center justify-between gap-3">
        {children}
        {picked.length === 0 && (
          <Button className="h-11 px-4" onClick={() => input.current?.click()}>
            <Camera />
            Add receipt
          </Button>
        )}
      </div>
      {picked.length > 0 && (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <p className="text-body-sm text-muted-foreground">
            Long receipt? Add more photos from top to bottom, overlapping a little.
          </p>
          <ul className="flex flex-wrap gap-2">
            {picked.map((photo, i) => (
              <li key={photo.url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                <img
                  src={photo.url}
                  alt={`Photo ${i + 1}`}
                  className="h-28 w-20 rounded-md border object-cover"
                />
                <Button
                  size="icon-sm"
                  variant="secondary"
                  className="absolute right-1 top-1 rounded-full"
                  aria-label={`Remove photo ${i + 1}`}
                  disabled={reading}
                  onClick={() => setPicked(picked.filter((p) => p !== photo))}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button onClick={read} disabled={reading}>
              {reading ? 'Reading…' : 'Read receipt'}
            </Button>
            <Button
              variant="outline"
              onClick={() => input.current?.click()}
              disabled={reading || picked.length >= MAX_PHOTOS}
            >
              <Plus />
              Add photo
            </Button>
          </div>
          {reading && (
            <p role="status" className="text-body-sm text-muted-foreground">
              Reading the receipt. A long one can take a minute.
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
