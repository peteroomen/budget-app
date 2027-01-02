import { MAX_PHOTOS } from './photos'

/** Photos of one receipt, as indexes into the chosen photos. */
export interface PhotoGroup {
  store: string | null
  photos: number[]
  /** False asks a person whether the photos belong together. */
  sure: boolean
}

/**
 * Checks how Claude sorted `count` photos, numbered from 1. Every photo ends up in exactly one
 * group: one that was left out or repeated is put on its own for a person to place.
 */
export function parseGroups(value: unknown, count: number): PhotoGroup[] {
  const raw = (value as { receipts?: unknown } | null)?.receipts
  const left = new Set(Array.from({ length: count }, (_, i) => i))
  const groups: PhotoGroup[] = []
  for (const entry of Array.isArray(raw) ? raw : []) {
    const { store, photos, sure } = (entry ?? {}) as Record<string, unknown>
    const mine = (Array.isArray(photos) ? photos : [])
      .map((n) => Number(n) - 1)
      .filter((i) => left.delete(i))
    const name = typeof store === 'string' ? store.trim().slice(0, 60) || null : null
    for (let i = 0; i < mine.length; i += MAX_PHOTOS)
      groups.push({
        store: name,
        photos: mine.slice(i, i + MAX_PHOTOS),
        sure: sure === true && mine.length <= MAX_PHOTOS,
      })
  }
  return [...groups, ...[...left].map((i) => ({ store: null, photos: [i], sure: true }))]
}

/** Moves a photo to another group, or to a new one of its own when `to` is null. */
export function movePhoto(groups: PhotoGroup[], photo: number, to: number | null): PhotoGroup[] {
  const moved = groups.map((g, i) =>
    i === to
      ? { ...g, photos: [...g.photos.filter((p) => p !== photo), photo], sure: true }
      : g.photos.includes(photo)
        ? { ...g, photos: g.photos.filter((p) => p !== photo), sure: true }
        : g
  )
  if (to === null) moved.push({ store: null, photos: [photo], sure: true })
  return moved.filter((g) => g.photos.length > 0)
}

/** Takes a photo out of the batch. */
export function removePhoto(groups: PhotoGroup[], photo: number): PhotoGroup[] {
  return groups
    .map((g) => ({ ...g, photos: g.photos.filter((p) => p !== photo) }))
    .filter((g) => g.photos.length > 0)
}

/** Puts every photo of one group on its own. */
export function splitGroup(groups: PhotoGroup[], index: number): PhotoGroup[] {
  return groups.flatMap((g, i) =>
    i === index ? g.photos.map((p) => ({ store: g.store, photos: [p], sure: true })) : [g]
  )
}

export function confirmGroup(groups: PhotoGroup[], index: number): PhotoGroup[] {
  return groups.map((g, i) => (i === index ? { ...g, sure: true } : g))
}

export function needsAnswer(group: PhotoGroup): boolean {
  return !group.sure && group.photos.length > 1
}
