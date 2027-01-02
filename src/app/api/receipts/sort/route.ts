import { parseGroups } from '@/lib/receipts/groups'
import { MAX_BATCH, photosFromForm } from '@/lib/receipts/photos'
import { sortReceiptPhotos } from '@/lib/receipts/sort'
import { createClient } from '@/lib/supabase/server'

export const maxDuration = 60

/** Sorts small copies of a person's photos into receipts. Saves nothing. */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Please sign in again.' }, { status: 401 })
  const input = await photosFromForm(await request.formData(), MAX_BATCH)
  if ('error' in input) return Response.json({ error: input.error }, { status: 400 })
  try {
    const sorted = await sortReceiptPhotos(input.photos)
    return Response.json({ groups: parseGroups(sorted, input.photos.length) })
  } catch (error) {
    console.error('[receipts] sort:', error instanceof Error ? error.message : error)
    return Response.json({ error: 'Unable to sort the photos.' }, { status: 502 })
  }
}
