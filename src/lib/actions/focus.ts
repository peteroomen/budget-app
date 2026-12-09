'use server'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { upsertBudget } from '@/lib/actions/budgets'
import {
  defaultFocusStyle,
  defaultFocusTarget,
  focusBaseline,
  focusBaselineWindow,
  type FocusBaseline,
} from '@/lib/finance/focus-baseline'
import { focusStartOptions } from '@/lib/finance/focus-goals'
import { addDays } from '@/lib/bank/akahu'
import { isCents, isValidDate } from '@/lib/import/validation'
import { snapshotWith } from '@/lib/queries/financial-snapshot'
import { readAll } from '@/lib/queries/all-rows'
import { createClient } from '@/lib/supabase/server'
import { nzDate } from '@/lib/utils/month'
import type { Account, Category, FocusGoal, FocusStyle } from '@/types'

export type FocusResult<T> = { data: T | null; error: string | null }

export interface FocusGoalPreview {
  baseline: FocusBaseline | null
  /** Why no baseline could be computed (the sheet then asks for one). */
  baselineError: string | null
  /** Months the computed baseline used, or the few complete months found. */
  months: string[]
  defaultTargetCents: number | null
  defaultStyle: FocusStyle
  startOptions: { today: string; nextMonth: string }
}

export interface FocusGoalSaved {
  goal: FocusGoal
  /** Whether the standing budget cap was set to the target. */
  capSet: boolean
}

const STYLES: FocusStyle[] = ['lumpy', 'one_off']

/** The signed-in user and their active household (membership-checked by the database). */
async function session() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const { data: householdId, error } = await supabase.rpc('get_my_household_id')
  if (error || typeof householdId !== 'string') return null
  return { supabase, userId: user.id, householdId }
}

async function expenseCategory(
  supabase: SupabaseClient,
  householdId: string,
  categoryId: string
): Promise<Category | null> {
  const { data } = await supabase
    .from('categories')
    .select('*')
    .eq('id', categoryId)
    .eq('household_id', householdId)
    .maybeSingle<Category>()
  return data?.type === 'expense' ? data : null
}

async function computeBaseline(supabase: SupabaseClient, categoryId: string, startOn: string) {
  const today = nzDate()
  const window = focusBaselineWindow(today)
  const [snapshot, accounts] = await Promise.all([
    snapshotWith(supabase, window.from, window.to),
    readAll<Account>((from, to) =>
      supabase.from('accounts').select('*').order('created_at').order('id').range(from, to)
    ),
  ])
  return focusBaseline({
    categoryId,
    accounts,
    transactions: snapshot.transactions,
    startOn,
    today,
  })
}

/** Writes the standing cap through the Budgets page's own action (a UI write, not chat). */
async function setCap(categoryId: string, cents: number): Promise<boolean> {
  const form = new FormData()
  form.set('category_id', categoryId)
  form.set('amount_cents', String(cents))
  const { error } = await upsertBudget({ error: null }, form)
  if (error) console.error('[focus] set cap:', error)
  return error === null
}

function revalidate() {
  revalidatePath('/budgets')
  revalidatePath('/dashboard')
}

function centsField(form: FormData, name: string): number | null | 'invalid' {
  const raw = form.get(name)
  if (typeof raw !== 'string' || raw === '') return null
  const cents = /^\d+$/.test(raw) ? Number(raw) : NaN
  return isCents(cents) && cents > 0 ? cents : 'invalid'
}

/** What the start sheet shows: the computed baseline, its months and the defaults. */
export async function previewFocusGoal(categoryId: string): Promise<FocusResult<FocusGoalPreview>> {
  const s = await session()
  if (!s) return { data: null, error: 'No household found' }
  const category = await expenseCategory(s.supabase, s.householdId, categoryId)
  if (!category) return { data: null, error: 'Focus goals are for expense categories only' }
  try {
    const today = nzDate()
    const result = await computeBaseline(s.supabase, categoryId, today)
    return {
      data: {
        baseline: result.data,
        baselineError: result.error,
        months: result.data ? result.data.months : result.months,
        defaultTargetCents: result.data ? defaultFocusTarget(result.data.baseline_cents) : null,
        defaultStyle: defaultFocusStyle(category.name),
        startOptions: focusStartOptions(today),
      },
      error: null,
    }
  } catch (error) {
    console.error('[focus] preview:', error)
    return { data: null, error: 'Spending data is unavailable. Please retry.' }
  }
}

/**
 * Starts a goal. Form fields: category_id, start_on (today or a future NZ date), style,
 * optional baseline_cents (an override; omitted = computed), optional target_cents (omitted =
 * 85% of baseline rounded down to $100) and set_cap ('false' to leave the budget cap alone).
 */
export async function startFocusGoal(
  _prev: FocusResult<FocusGoalSaved>,
  form: FormData
): Promise<FocusResult<FocusGoalSaved>> {
  const categoryId = form.get('category_id')
  const startOn = form.get('start_on')
  const style = form.get('style')
  const baselineInput = centsField(form, 'baseline_cents')
  const targetInput = centsField(form, 'target_cents')
  const today = nzDate()
  if (typeof categoryId !== 'string' || !categoryId)
    return { data: null, error: 'Category is required' }
  if (!isValidDate(startOn) || startOn < today || startOn > addDays(today, 366))
    return { data: null, error: 'Start today or on a date within the next year' }
  if (typeof style !== 'string' || !STYLES.includes(style as FocusStyle))
    return { data: null, error: 'Choose a style' }
  if (baselineInput === 'invalid') return { data: null, error: 'Baseline must be more than $0' }
  if (targetInput === 'invalid') return { data: null, error: 'Target must be more than $0' }

  const s = await session()
  if (!s) return { data: null, error: 'No household found' }
  if (!(await expenseCategory(s.supabase, s.householdId, categoryId)))
    return { data: null, error: 'Focus goals are for expense categories only' }

  let computed
  try {
    computed = await computeBaseline(s.supabase, categoryId, startOn)
  } catch (error) {
    console.error('[focus] baseline:', error)
    return { data: null, error: 'Spending data is unavailable. Please retry.' }
  }
  const baselineCents = baselineInput ?? computed.data?.baseline_cents ?? null
  if (baselineCents === null) return { data: null, error: computed.error }
  // A manual baseline (an override, or no computed one) records no months.
  const months =
    computed.data && computed.data.baseline_cents === baselineCents ? computed.data.months : []
  const targetCents = targetInput ?? defaultFocusTarget(baselineCents)

  const { data: goal, error } = await s.supabase
    .from('focus_goals')
    .insert({
      household_id: s.householdId,
      category_id: categoryId,
      baseline_cents: baselineCents,
      baseline_months: months,
      target_cents: targetCents,
      style,
      started_on: startOn,
      created_by: s.userId,
    })
    .select('*')
    .single<FocusGoal>()
  if (error || !goal) {
    if (error?.code === '23505') return { data: null, error: 'This category already has a goal' }
    console.error('[focus] start:', error?.message)
    return { data: null, error: 'The goal could not be saved. Please retry.' }
  }
  const wantCap = form.get('set_cap') !== 'false'
  const capSet = wantCap && (await setCap(categoryId, targetCents))
  revalidate()
  return !wantCap || capSet
    ? { data: { goal, capSet }, error: null }
    : { data: { goal, capSet }, error: 'Goal started, but the budget cap could not be updated.' }
}

/**
 * A new target from today: ends the active row and starts its successor atomically
 * (update_focus_target), so past months keep the target they were judged by.
 */
export async function updateFocusTarget(
  goalId: string,
  targetCents: number,
  options: { alsoSetCap?: boolean } = {}
): Promise<FocusResult<FocusGoalSaved>> {
  if (!goalId) return { data: null, error: 'Goal is required' }
  if (!isCents(targetCents) || targetCents <= 0)
    return { data: null, error: 'Target must be more than $0' }
  const s = await session()
  if (!s) return { data: null, error: 'No household found' }
  const { data: goal, error } = await s.supabase
    .rpc('update_focus_target', { p_goal: goalId, p_target_cents: targetCents })
    .single<FocusGoal>()
  if (error || !goal) {
    console.error('[focus] update target:', error?.message)
    return { data: null, error: 'The target could not be changed. Please retry.' }
  }
  const wantCap = options.alsoSetCap ?? true
  const capSet = wantCap && (await setCap(goal.category_id, targetCents))
  revalidate()
  return !wantCap || capSet
    ? { data: { goal, capSet }, error: null }
    : { data: { goal, capSet }, error: 'Target changed, but the budget cap could not be updated.' }
}

/**
 * Ends a goal today (NZ). A goal that has not started yet ends on its start date, so it covers
 * no days. The standing budget cap is left as it is.
 */
export async function endFocusGoal(goalId: string): Promise<FocusResult<FocusGoal>> {
  if (!goalId) return { data: null, error: 'Goal is required' }
  const s = await session()
  if (!s) return { data: null, error: 'No household found' }
  const { data: current } = await s.supabase
    .from('focus_goals')
    .select('started_on')
    .eq('id', goalId)
    .is('ended_on', null)
    .maybeSingle<Pick<FocusGoal, 'started_on'>>()
  if (!current) return { data: null, error: 'No active goal found' }
  const today = nzDate()
  const { data: goal, error } = await s.supabase
    .from('focus_goals')
    .update({ ended_on: current.started_on > today ? current.started_on : today })
    .eq('id', goalId)
    .is('ended_on', null)
    .select('*')
    .maybeSingle<FocusGoal>()
  if (error || !goal) {
    console.error('[focus] end:', error?.message ?? 'no row')
    return { data: null, error: 'The goal could not be ended. Please retry.' }
  }
  revalidate()
  return { data: goal, error: null }
}
