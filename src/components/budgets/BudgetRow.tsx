'use client'

import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { budgetState } from '@/lib/finance/amounts'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { FocusSwitch } from '@/components/budgets/focus/FocusSwitch'
import { formatWholeNZD as formatNZD } from '@/components/budgets/focus/money'
import type { BudgetWithActual } from '@/lib/queries/budgets'
import type { FocusGoal } from '@/types'

interface BudgetRowProps {
  item: BudgetWithActual
  month: string
  goal: FocusGoal | null
  onEditBudget: () => void
  onOpenFocus: () => void
}

/** Keeps clicks inside a cell from opening the row's budget dialog. */
const stop = {
  onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
  onKeyDown: (e: React.SyntheticEvent) => e.stopPropagation(),
}

export function BudgetRow({ item, month, goal, onEditBudget, onOpenFocus }: BudgetRowProps) {
  const { category, budget, actual_cents } = item
  const budgetCents = budget?.amount_cents ?? 0
  const state = budgetState(actual_cents, budget?.amount_cents ?? null)
  const indicatorClassName = state.over
    ? 'bg-destructive'
    : state.approaching
      ? 'bg-warning'
      : 'bg-success'
  const pctBadgeVariant: BadgeProps['variant'] = state.over
    ? 'danger'
    : state.approaching
      ? 'warn'
      : 'outline'
  const leftOrOver = budget
    ? state.over
      ? { amount: formatNZD(actual_cents - budgetCents), label: 'over', over: true }
      : { amount: formatNZD(budgetCents - actual_cents), label: 'left', over: false }
    : null

  return (
    <tr
      onClick={onEditBudget}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onEditBudget()
        }
      }}
      tabIndex={0}
      role="button"
      className="cursor-pointer transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:bg-muted/30"
    >
      <td className="pl-4 pr-2 py-3.5 align-middle">
        <span
          className="block h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: category.color ?? 'hsl(var(--primary))' }}
        />
      </td>

      <td className="px-3 py-3.5 align-middle">
        <p className="truncate text-[13.5px] font-medium">{category.name}</p>
        <p className="mt-0.5 truncate font-mono text-[11.5px] tabular-nums text-muted-foreground">
          {formatNZD(actual_cents)} spent
          {leftOrOver && (
            <>
              {' · '}
              <span className={leftOrOver.over ? 'text-destructive' : ''}>
                {leftOrOver.amount} {leftOrOver.label}
              </span>
            </>
          )}
        </p>
      </td>

      {budget ? (
        <>
          <td className="px-3 py-3.5 align-middle">
            <Progress
              value={state.progress}
              className="h-1.5"
              indicatorClassName={indicatorClassName}
            />
          </td>
          <td className="px-3 py-3.5 align-middle text-right font-mono text-[13px] tabular-nums">
            {formatNZD(budgetCents)}
          </td>
          <td className="pr-2 pl-2 py-3.5 align-middle">
            <Badge variant={pctBadgeVariant} className="font-mono tabular-nums">
              {state.percent === null
                ? state.over
                  ? 'Over'
                  : state.at
                    ? 'At cap'
                    : 'Under'
                : `${state.percent}%`}
            </Badge>
          </td>
        </>
      ) : (
        <td className="px-3 py-3.5 align-middle" colSpan={3}>
          <span className="whitespace-nowrap text-[11px] text-muted-foreground">No budget set</span>
        </td>
      )}

      <td className="px-2 py-2 align-middle" {...stop}>
        <div className="flex flex-col items-center gap-0.5">
          <FocusSwitch categoryName={category.name} goal={goal} onStart={onOpenFocus} />
          {goal && (
            <button
              type="button"
              onClick={onOpenFocus}
              title="Change focus target"
              className="font-mono text-[10.5px] tabular-nums text-primary hover:underline"
            >
              {formatNZD(goal.target_cents)}
            </button>
          )}
        </div>
      </td>

      <td className="pr-3 py-3.5 align-middle" {...stop}>
        <Link
          href={`/transactions?cat=${category.id}&month=${month}`}
          title="View transactions"
          className="flex items-center justify-center text-muted-foreground/50 transition-colors hover:text-foreground"
        >
          <ExternalLink size={13} />
        </Link>
      </td>
    </tr>
  )
}
