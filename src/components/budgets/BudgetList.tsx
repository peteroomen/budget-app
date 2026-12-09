'use client'

import { useState } from 'react'
import { SetBudgetDialog } from '@/components/budgets/SetBudgetDialog'
import { BudgetRow } from '@/components/budgets/BudgetRow'
import { FocusGoalSheet } from '@/components/budgets/focus/FocusGoalSheet'
import { FOCUS_GOAL_WARN_COUNT } from '@/lib/finance/focus-goals'
import type { BudgetWithActual } from '@/lib/queries/budgets'
import type { FocusGoal } from '@/types'

interface BudgetListProps {
  items: BudgetWithActual[]
  month: string
  /** Active focus goals (not yet ended), at most one per category. */
  focusGoals: FocusGoal[]
}

export function BudgetList({ items, month, focusGoals }: BudgetListProps) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const goals = new Map(focusGoals.map((g) => [g.category_id, g]))
  const focusItem = items.find((i) => i.category.id === focusId)

  return (
    <>
      {focusGoals.length > FOCUS_GOAL_WARN_COUNT && (
        <p className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm text-warning">
          {focusGoals.length} focus goals are active. Two or three is easier to stick to.
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[640px] table-fixed border-collapse">
          {/* dot / name / bar / amount / badge / focus / link */}
          <colgroup>
            <col className="w-10" />
            <col className="w-52" />
            <col />
            <col className="w-24" />
            <col className="w-20" />
            <col className="w-20" />
            <col className="w-10" />
          </colgroup>

          <thead>
            <tr className="border-b border-border">
              <th />
              <th className="px-3 py-3 text-left align-middle">
                <p className="text-[13px] font-medium text-foreground">All categories</p>
                <p className="text-[11px] text-muted-foreground">Click a budget to edit</p>
              </th>
              <th />
              <th />
              <th />
              <th className="px-2 py-3 text-center align-middle text-[11px] font-medium text-muted-foreground">
                Focus
              </th>
              <th />
            </tr>
          </thead>

          <tbody className="divide-y divide-border">
            {items.map((item) => (
              <BudgetRow
                key={item.category.id}
                item={item}
                month={month}
                goal={goals.get(item.category.id) ?? null}
                onEditBudget={() => setOpenId(item.category.id)}
                onOpenFocus={() => setFocusId(item.category.id)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Dialogs are portals — safe to render outside the table */}
      {items.map(({ category, budget }) => (
        <SetBudgetDialog
          key={category.id}
          categoryId={category.id}
          categoryName={category.name}
          existing={budget}
          open={openId === category.id}
          onOpenChange={(open) => setOpenId(open ? category.id : null)}
        />
      ))}
      {focusItem && (
        <FocusGoalSheet
          key={focusItem.category.id}
          categoryId={focusItem.category.id}
          categoryName={focusItem.category.name}
          goal={goals.get(focusItem.category.id) ?? null}
          activeCount={focusGoals.length}
          open
          onOpenChange={(open) => !open && setFocusId(null)}
        />
      )}
    </>
  )
}
