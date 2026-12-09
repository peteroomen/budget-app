import { monthDateRange, nextMonth } from '@/lib/utils/month'
import type { FocusGoal } from '@/types'

/** Past this many active goals the Budgets page warns that focus is spread too thin. */
export const FOCUS_GOAL_WARN_COUNT = 4

type GoalDates = Pick<FocusGoal, 'category_id' | 'started_on' | 'ended_on' | 'created_at'>

/** A goal row covers [started_on, ended_on): the day it ends belongs to the next row. */
export function isGoalActiveOn(goal: Pick<FocusGoal, 'started_on' | 'ended_on'>, date: string) {
  return goal.started_on <= date && (goal.ended_on === null || date < goal.ended_on)
}

/** Goals not yet ended, including ones that start in the future. */
export function activeFocusGoals<T extends Pick<FocusGoal, 'ended_on'>>(goals: T[]): T[] {
  return goals.filter((g) => g.ended_on === null)
}

/** The row that applied to a category on a date, if any. */
export function goalOnDate<T extends GoalDates>(
  goals: T[],
  categoryId: string,
  date: string
): T | null {
  return goals.find((g) => g.category_id === categoryId && isGoalActiveOn(g, date)) ?? null
}

/**
 * One goal row per category for a `YYYY-MM` month: of the rows that covered any day of the
 * month, the one that started last. A target changed mid-month judges that month by the new
 * target; a goal ended mid-month still judges it by its last target.
 */
export function goalsForMonth<T extends GoalDates>(goals: T[], month: string): T[] {
  const { dateFrom, dateTo } = monthDateRange(month)
  const latest = new Map<string, T>()
  for (const g of goals) {
    const overlaps = g.started_on <= dateTo && (g.ended_on === null || g.ended_on > dateFrom)
    if (!overlaps || g.started_on === g.ended_on) continue
    const current = latest.get(g.category_id)
    if (
      !current ||
      g.started_on > current.started_on ||
      (g.started_on === current.started_on && g.created_at > current.created_at)
    )
      latest.set(g.category_id, g)
  }
  return [...latest.values()]
}

/** The two start dates the sheet offers: today, or the 1st of next month (NZ dates). */
export function focusStartOptions(today: string): { today: string; nextMonth: string } {
  return { today, nextMonth: `${nextMonth(today.slice(0, 7))}-01` }
}
