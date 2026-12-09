import { addDays } from '@/lib/bank/akahu'
import {
  focusSectionView,
  focusSnapshotFrom,
  type FocusSectionView,
} from '@/lib/finance/focus-view'
import { nextMonth, nzDate } from '@/lib/utils/month'
import { getAccounts } from './accounts'
import { getFinancialSnapshot } from './financial-snapshot'
import { getFocusGoals } from './focus'

export type {
  FocusCardView,
  FocusPastRowView,
  FocusSectionView,
  FocusSeriesPoint,
} from '@/lib/finance/focus-view'

/** financial_snapshot accepts at most 1461 days. */
const MAX_SNAPSHOT_DAYS = 1460

/**
 * The dashboard Focus section for a `YYYY-MM` month: the goal rows, accounts and one snapshot
 * from the earliest month any figure reads to today, turned into a view model.
 */
export async function getFocusSection(
  month: string
): Promise<{ data: FocusSectionView | null; error: string | null }> {
  try {
    const goals = await getFocusGoals()
    const today = nzDate()
    if (!goals.length && month !== today.slice(0, 7))
      return { data: { kind: 'hidden' }, error: null }
    // Whole months only: clamp to the 1st of the first month inside the RPC's limit.
    const limit = `${nextMonth(addDays(today, -MAX_SNAPSHOT_DAYS).slice(0, 7))}-01`
    const wanted = focusSnapshotFrom(goals, month)
    const from = wanted < limit ? limit : wanted
    const [accounts, snapshot] = await Promise.all([
      getAccounts(),
      getFinancialSnapshot(from, today),
    ])
    return {
      data: focusSectionView({ goals, accounts, snapshot, month, today, from }),
      error: null,
    }
  } catch (err) {
    console.error('[focus] dashboard section:', err instanceof Error ? err.message : err)
    return { data: null, error: 'Focus figures are unavailable right now. Please retry.' }
  }
}
