export const MAX_PHOTOS = 6
/** Photos a person can choose at once, for several receipts. */
export const MAX_BATCH = 20
/** Vercel refuses request bodies over 4.5 MB, so the browser shrinks photos to fit this. */
export const MAX_PHOTOS_BYTES = 4_000_000

export type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp'
export interface ReceiptPhoto {
  bytes: Uint8Array
  type: PhotoType
}

/** The type from the file's own bytes. The browser's claim is not trusted. */
export function photoType(b: Uint8Array): PhotoType | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  const ascii = (from: number) => String.fromCharCode(...b.slice(from, from + 4))
  if (ascii(0) === 'RIFF' && ascii(8) === 'WEBP') return 'image/webp'
  return null
}

export async function photosFromForm(
  form: FormData,
  max = MAX_PHOTOS
): Promise<{ photos: ReceiptPhoto[] } | { error: string }> {
  const files = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length === 0) return { error: 'Add at least one photo.' }
  if (files.length > max) return { error: `Use ${max} photos or fewer.` }
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_PHOTOS_BYTES)
    return { error: 'Those photos are too large. Try fewer.' }
  const photos: ReceiptPhoto[] = []
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const type = photoType(bytes)
    if (!type) return { error: 'Photos must be JPEG, PNG or WebP.' }
    photos.push({ bytes, type })
  }
  return { photos }
}
