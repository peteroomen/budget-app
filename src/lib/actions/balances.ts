'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { addDays, nzMidnight } from '@/lib/bank/akahu'
import { isValidDate, parseMoney } from '@/lib/import/validation'
import { nzDate } from '@/lib/utils/month'

type ActionResult = { error: string | null }

/** A manual balance is the closing balance at the end of the given NZ day. */
export async function setAccountBalance(
  _prev: ActionResult,
  formData: FormData
): Promise<ActionResult> {
  const accountId = formData.get('accountId')
  const date = formData.get('date')
  const amount = formData.get('amount')
  const note = formData.get('note')
  if (typeof accountId !== 'string' || !accountId) return { error: 'Account is required' }
  if (!isValidDate(date) || date < '2000-01-01' || date > nzDate())
    return { error: 'Choose a date that is not in the future' }
  const cents = typeof amount === 'string' ? parseMoney(amount.replace(/^\$/, '')) : null
  if (cents === null) return { error: 'Enter the balance in dollars, e.g. 1234.56 or -50' }
  const trimmed = typeof note === 'string' ? note.trim() : ''
  if (trimmed.length > 200) return { error: 'Keep the note under 200 characters' }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { error } = await supabase.from('account_balances').upsert(
    {
      account_id: accountId,
      as_of: new Date(nzMidnight(addDays(date, 1)) - 1000).toISOString(),
      as_of_date: date,
      balance_cents: cents,
      source: 'manual',
      note: trimmed || null,
      created_by: user.id,
    },
    { onConflict: 'account_id,as_of_date,source' }
  )
  if (error) {
    console.error('[balances] set:', error.message)
    return { error: 'The balance could not be saved. Please retry.' }
  }
  revalidatePath('/settings')
  return { error: null }
}

export async function deleteAccountBalance(id: string): Promise<ActionResult> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('account_balances')
    .delete()
    .eq('id', id)
    .eq('source', 'manual')
    .select('id')
  if (error) {
    console.error('[balances] delete:', error.message)
    return { error: 'The balance could not be removed. Please retry.' }
  }
  if (!data?.length) return { error: 'Balance not found' }
  revalidatePath('/settings')
  return { error: null }
}
