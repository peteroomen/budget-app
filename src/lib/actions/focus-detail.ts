'use server'

import { addDays } from '@/lib/bank/akahu'
import {
  detailSnapshotFrom,
  focusDetailView,
  latestGoalRow,
  type FocusDetailView,
} from '@/lib/finance/focus-detail-view'
import { getAccounts } from '@/lib/queries/accounts'
import { getFinancialSnapshot } from '@/lib/queries/financial-snapshot'
import { getFocusGoals } from '@/lib/queries/focus'
import { createClient } from '@/lib/supabase/server'
import { nextMonth, nzDate } from '@/lib/utils/month'

/** financial_snapshot accepts at most 1461 days. */
const MAX_SNAPSHOT_DAYS = 1460

/**
 * The focus detail sheet for one category: up to 18 months of trend, 16 weeks, brands and
 * habit rates, from one snapshot. Called when the sheet opens, so the dashboard stays fast.
 */
export async function loadFocusDetail(
  categoryId: string
): Promise<{ data: FocusDetailView | null; error: string | null }> {
  if (typeof categoryId !== 'string' || !categoryId)
    return { data: null, error: 'Category is required' }
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return { data: null, error: 'Please sign in again.' }
    const goals = await getFocusGoals()
    const goal = latestGoalRow(goals, categoryId)
    if (!goal) return { data: null, error: 'No focus goal for this category.' }
    const today = nzDate()
    const limit = `${nextMonth(addDays(today, -MAX_SNAPSHOT_DAYS).slice(0, 7))}-01`
    const wanted = detailSnapshotFrom(goal, today)
    const from = wanted < limit ? limit : wanted
    const [accounts, snapshot] = await Promise.all([
      getAccounts(),
      getFinancialSnapshot(from, today),
    ])
    const category = snapshot.categories.find((c) => c.id === categoryId)
    const data = focusDetailView({
      goals,
      categoryId,
      categoryRef: {
        id: categoryId,
        name: category?.name ?? 'Category',
        color: category?.color ?? null,
      },
      accounts,
      snapshot,
      today,
      from,
    })
    return data ? { data, error: null } : { data: null, error: 'No focus goal for this category.' }
  } catch (err) {
    console.error('[focus] detail:', err instanceof Error ? err.message : err)
    return { data: null, error: 'The trend is unavailable right now. Please retry.' }
  }
}
