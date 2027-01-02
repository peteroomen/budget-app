import { MAX_PHOTOS_BYTES } from './photos'

/** Long edges to try, largest first. Small print needs the pixels. */
const EDGES = [2400, 2000, 1600, 1200]
/** Enough to see which photos belong together. */
export const SMALL = [1000, 800, 600]

/** Browser only. Re-encodes a photo so that `count` of them fit in one request. */
export async function shrinkPhoto(file: File, count: number, edges = EDGES): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    for (const edge of edges) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.82)
      )
      if (blob && blob.size <= MAX_PHOTOS_BYTES / count)
        return new File([blob], 'receipt.jpg', { type: 'image/jpeg' })
    }
  } finally {
    bitmap.close()
  }
  throw new Error('Photo is too large')
}
