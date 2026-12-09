import type { FinancialTransaction } from '@/lib/queries/financial-snapshot'
import { median } from './months'

/*
 * The one-off rule, shared by the Claude connector's category detail and the focus dashboard
 * (`one_off` style goals), so both call the same purchases one-offs.
 */

type OneOffTransaction = Pick<
  FinancialTransaction,
  'amount_cents' | 'merchant_name' | 'description'
>

/** The merchant a recurring flag is keyed on: the stored name, else the bank description. */
export const merchantKey = (t: Pick<FinancialTransaction, 'merchant_name' | 'description'>) =>
  t.merchant_name ?? t.description

export const ONE_OFF_RULE =
  'A debit is a one-off when it is at least 3× the median debit in this category over the baseline months (or at least 25% of the baseline monthly average, whichever is larger) and its merchant is not flagged recurring.'

/** Large, non-recurring debits that distort a month (e.g. a Christmas Costco shop). */
export function oneOffs<T extends OneOffTransaction>(
  target: T[],
  baselineDebits: number[],
  baselineMonthlyAvg: number | null,
  recurringMerchants: Set<string>
) {
  const reference =
    median(baselineDebits) ??
    median(target.filter((t) => t.amount_cents < 0).map((t) => -t.amount_cents))
  if (reference === null) return { threshold_cents: null, items: [] as T[] }
  const threshold = Math.max(
    3 * reference,
    baselineMonthlyAvg === null ? 0 : Math.round(0.25 * baselineMonthlyAvg)
  )
  const items = target.filter(
    (t) =>
      t.amount_cents < 0 && -t.amount_cents >= threshold && !recurringMerchants.has(merchantKey(t))
  )
  return { threshold_cents: threshold, items }
}
