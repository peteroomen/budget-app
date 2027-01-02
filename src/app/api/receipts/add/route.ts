import { revalidatePath } from 'next/cache'
import { photosFromForm } from '@/lib/receipts/photos'
import { scanReceipt } from '@/lib/receipts/scan'
import { createClient } from '@/lib/supabase/server'

export const maxDuration = 120

/** Reads one receipt. Not a server action, because a browser runs those one at a time. */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Please sign in again.' }, { status: 401 })
  const input = await photosFromForm(await request.formData())
  if ('error' in input) return Response.json({ error: input.error }, { status: 400 })
  const result = await scanReceipt(supabase, user.id, input.photos)
  if (result.error !== null) return Response.json({ error: result.error }, { status: 503 })
  revalidatePath('/receipts', 'layout')
  revalidatePath('/transactions')
  return Response.json(result.data)
}
