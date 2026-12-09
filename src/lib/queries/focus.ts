import { cache } from 'react'
import { activeFocusGoals, goalsForMonth } from '@/lib/finance/focus-goals'
import { createClient } from '@/lib/supabase/server'
import type { FocusGoal } from '@/types'
import { readAll } from './all-rows'

/** Every focus goal row of the active household (RLS), oldest first. Cached per request. */
export const getFocusGoals = cache(async (): Promise<FocusGoal[]> => {
  const supabase = await createClient()
  return readAll<FocusGoal>((from, to) =>
    supabase
      .from('focus_goals')
      .select('*')
      .order('started_on', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id')
      .range(from, to)
  )
})

/** Goals not yet ended, including ones that start in the future. One per category. */
export async function getActiveFocusGoals(): Promise<FocusGoal[]> {
  return activeFocusGoals(await getFocusGoals())
}

/**
 * The goal row that judges each category in a `YYYY-MM` month: of the rows active on any day
 * of the month, the one that started last. Empty for a month before the first goal.
 */
export async function getFocusGoalsForMonth(month: string): Promise<FocusGoal[]> {
  return goalsForMonth(await getFocusGoals(), month)
}
