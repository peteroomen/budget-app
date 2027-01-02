import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PhotoGroup } from '@/lib/receipts/groups'
import { MAX_BATCH } from '@/lib/receipts/photos'
import { shrinkPhoto, SMALL } from '@/lib/receipts/shrink'

const AT_ONCE = 3
const FAILED = 'Something went wrong. Check your connection and try again.'

export interface BatchPhoto {
  file: File
  small: File
  url: string
}

export type ReadState =
  | { state: 'waiting' | 'reading' }
  | { state: 'ready' | 'failed'; id: string }
  | { state: 'error'; message: string }

async function post<T>(path: string, files: File[]): Promise<T> {
  const form = new FormData()
  files.forEach((file) => form.append('photos', file))
  const response = await fetch(path, { method: 'POST', body: form })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body) throw new Error(body?.error ?? FAILED)
  return body as T
}

/** Photos for several receipts: choose, let Claude sort them, check, then read a few at a time. */
export function useReceiptBatch() {
  const router = useRouter()
  const urls = useRef<string[]>([])
  const [photos, setPhotos] = useState<BatchPhoto[]>([])
  const [groups, setGroups] = useState<PhotoGroup[]>([])
  const [reads, setReads] = useState<ReadState[] | null>(null)
  const [sorting, setSorting] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const busy = reads?.some((r) => r.state === 'waiting' || r.state === 'reading') ?? false

  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), [])
  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  async function add(files: File[]) {
    const kept = groups.flatMap((g) => g.photos).map((i) => photos[i]!)
    const chosen = files.slice(0, MAX_BATCH - kept.length)
    if (chosen.length === 0) return
    const notices = chosen.length < files.length ? [`Tide takes ${MAX_BATCH} photos at once.`] : []
    setNotice(null)
    setSorting(kept.length + chosen.length)
    const next = [...kept]
    for (const file of chosen) {
      try {
        const small = await shrinkPhoto(file, MAX_BATCH, SMALL)
        const url = URL.createObjectURL(small)
        urls.current.push(url)
        next.push({ file, small, url })
      } catch {
        notices.push(`Tide could not open ${file.name}.`)
      }
    }
    let sorted: PhotoGroup[] = next.map((_, i) => ({ store: null, photos: [i], sure: true }))
    if (next.length > 1)
      try {
        const files = next.map((p) => p.small)
        sorted = (await post<{ groups: PhotoGroup[] }>('/api/receipts/sort', files)).groups
      } catch {
        notices.push('Tide could not sort the photos. Tap one to put it with its receipt.')
      }
    setPhotos(next)
    setGroups(sorted)
    setNotice(notices.join(' ') || null)
    setSorting(0)
  }

  async function read() {
    const states: ReadState[] = groups.map((_, i) => {
      const before = reads?.[i]
      return before && before.state !== 'error' ? before : { state: 'waiting' }
    })
    const set = (i: number, state: ReadState) => {
      states[i] = state
      setReads([...states])
    }
    setReads([...states])
    const queue = groups.flatMap((_, i) => (states[i]!.state === 'waiting' ? [i] : []))
    const work = async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        set(i, { state: 'reading' })
        try {
          const mine = groups[i]!.photos.map((p) => photos[p]!.file)
          const files: File[] = []
          for (const file of mine) files.push(await shrinkPhoto(file, mine.length))
          const { id, status } = await post<{ id: string; status: 'ready' | 'failed' }>(
            '/api/receipts/add',
            files
          )
          set(i, { state: status, id })
        } catch (error) {
          const message = error instanceof Error && error.name === 'Error' ? error.message : FAILED
          set(i, { state: 'error', message })
        }
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, work))
    const [only] = states
    if (states.length === 1 && only && 'id' in only) router.push(`/receipts/${only.id}`)
    else router.refresh()
  }

  function clear() {
    setPhotos([])
    setGroups([])
    setReads(null)
    setNotice(null)
  }

  return { photos, groups, setGroups, reads, busy, sorting, notice, add, read, clear }
}
